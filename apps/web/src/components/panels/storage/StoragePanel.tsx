import { useAppDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { useEffect, useMemo, useState, useCallback } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useStorageStore, StorageFileInfo } from '@/stores/storageStore';
import {
  HardDrive,
  Folder,
  File,
  Image as ImageIcon,
  Video as VideoIcon,
  Music,
  FileText,
  Code,
  Trash2,
  Download,
  RefreshCw,
  ArrowUp,
  List,
  Grid3X3,
  ChevronRight,
  Home,
  AlertCircle,
  FileX,
  ExternalLink,
  Eye,
  X,
  Box,
  Film,
} from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useNavigate } from 'react-router-dom';
import { pathForView } from '@/routes/routePaths';
import { Model3DViewer, isViewable3DFormat } from '@/components/panels/model3d/Model3DViewer';

function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function getFileIcon(mimeCategory: string) {
  const iconProps = { size: 16 };
  switch (mimeCategory) {
    case 'image':
      return <ImageIcon {...iconProps} className="text-[var(--pink)]" />;
    case 'video':
      return <VideoIcon {...iconProps} className="text-[var(--accent-2)]" />;
    case 'audio':
      return <Music {...iconProps} className="text-[var(--cyan, #06b6d4)]" />;
    case 'model3d':
      return <Box {...iconProps} className="text-[var(--accent-2)]" />;
    case 'json':
      return <Code {...iconProps} className="text-[var(--amber)]" />;
    case 'text':
      return <FileText {...iconProps} className="text-[var(--text-2)]" />;
    default:
      return <File {...iconProps} className="text-[var(--text-3)]" />;
  }
}

function getFileIconLarge(mimeCategory: string) {
  const props = { size: 32 };
  switch (mimeCategory) {
    case 'image':
      return <ImageIcon {...props} className="opacity-40" />;
    case 'video':
      return <VideoIcon {...props} className="opacity-40" />;
    case 'audio':
      return <Music {...props} className="opacity-40" />;
    case 'model3d':
      return <Box {...props} className="opacity-40" />;
    case 'json':
      return <Code {...props} className="opacity-40" />;
    case 'text':
      return <FileText {...props} className="opacity-40" />;
    default:
      return <File {...props} className="opacity-40" />;
  }
}

export function StoragePanel() {
  const {
    sources,
    activeSourceId,
    isLoadingSources,
    files,
    currentPath,
    isLoadingFiles,
    filesError,
    selectedFile,
    previewContent,
    isLoadingPreview,
    viewMode,
    filter,
    loadSources,
    setActiveSource,
    navigateToDir,
    navigateUp,
    selectFile,
    deleteFile,
    deleteFiles,
    setViewMode,
    setFilter,
    getFileUrl,
    getBreadcrumbs,
  } = useStorageStore();

  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();
  const navigate = useNavigate();

  /**
   * Hands a storage file over to the 3D panel. The file is a plain URL, so we
   * pass it as a router state hint; the 3D panel opens its history with the
   * model selected when it recognises the shape.
   */
  const openInModel3DPanel = useCallback(
    (file: StorageFileInfo) => {
      if (file.type !== 'file') return;
      navigate(pathForView('3d'), {
        state: { previewModelUrl: getFileUrl(file), previewModelName: file.name },
      });
    },
    [navigate, getFileUrl],
  );

  /**
   * Hands a storage file over to the Image panel. Mirrors the 3D handoff —
   * the Image panel registers the URL as a history entry on arrival.
   */
  const openInImagePanel = useCallback(
    (file: StorageFileInfo) => {
      if (file.type !== 'file') return;
      navigate(pathForView('image'), {
        state: { previewImageUrl: getFileUrl(file), previewImageName: file.name },
      });
    },
    [navigate, getFileUrl],
  );

  /**
   * Hands a storage file over to the Video panel. Mirrors the image handoff —
   * the Video panel registers the URL as a history entry on arrival.
   */
  const openInVideoPanel = useCallback(
    (file: StorageFileInfo) => {
      if (file.type !== 'file') return;
      navigate(pathForView('video'), {
        state: { previewVideoUrl: getFileUrl(file), previewVideoName: file.name },
      });
    },
    [navigate, getFileUrl],
  );

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  // Clear bulk selection when navigating to a different directory or source.
  useEffect(() => {
    setSelectedPaths(new Set());
  }, [currentPath, activeSourceId]);

  // Filter files
  const filteredFiles = useMemo(() => {
    if (filter === 'all') return files;
    return files.filter((f) => f.type === 'directory' || f.mimeCategory === filter);
  }, [files, filter]);

  const activeSource = sources.find((s) => s.id === activeSourceId);
  const breadcrumbs = getBreadcrumbs();

  const handleDownload = useCallback(
    async (file: StorageFileInfo) => {
      const url = getFileUrl(file);
      if (!url) return;
      try {
        // A raw `fetch`, not `lib/api`: this pulls the file's *bytes* to build a
        // download blob, so `api()`'s `response.json()` unwrapping is wrong here.
        const response = await fetch(url);
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(blobUrl);
      } catch (error) {
        console.error('Download failed:', error);
      }
    },
    [getFileUrl],
  );

  const handleDeleteConfirm = async (file: StorageFileInfo) => {
    const success = await deleteFile(file);
    if (success) {
      setConfirmDelete(null);
      // Deselect if deleted
      if (selectedFile?.path === file.path) {
        selectFile(null);
      }
    } else {
      pushToast('Failed to delete file');
    }
  };

  // ─── Bulk selection helpers ────────────────────────────────────────────────
  const toggleSelect = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const clearSelection = () => setSelectedPaths(new Set());

  const selectedFiles = useMemo(
    () => filteredFiles.filter((f) => selectedPaths.has(f.path)),
    [filteredFiles, selectedPaths],
  );
  const allSelected = filteredFiles.length > 0 && filteredFiles.every((f) => selectedPaths.has(f.path));

  const toggleSelectAll = () => {
    setSelectedPaths(allSelected ? new Set() : new Set(filteredFiles.map((f) => f.path)));
  };

  const handleBulkDownload = () => {
    for (const file of selectedFiles) {
      if (file.type === 'file') void handleDownload(file);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedFiles.length === 0) return;
    const confirmed = await dialog.confirm({
      title: 'Delete selected items',
      message: `Are you sure you want to delete ${selectedFiles.length} selected item(s)? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    const success = await deleteFiles(selectedFiles);
    pushToast(success ? `Deleted ${selectedFiles.length} item(s)` : 'Failed to delete some items');
    clearSelection();
  };

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      {/* Header */}
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Storage & Vectors</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Browse generated outputs, workflow results, and files from connected runtimes.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => loadSources()}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3.5 h-full">
        {/* Source Tabs */}
        {isLoadingSources ? (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-[13px] text-[var(--text-2)]">
              <RefreshCw size={14} className="animate-spin" /> Loading sources...
            </div>
          </div>
        ) : sources.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-[13px] text-[var(--text-2)]">
              <AlertCircle size={14} /> No storage sources available
            </div>
          </div>
        ) : (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-2.5 py-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {sources.map((source) => (
                <button
                  key={source.id}
                  className={`-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${activeSourceId === source.id ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'}`}
                  onClick={() => setActiveSource(source.id)}
                >
                  <HardDrive size={14} />
                  {source.label}
                  {!source.exists && <span className="text-[10px] text-[var(--red)] ml-1">offline</span>}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active source info & breadcrumbs */}
        {activeSource && (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2">
            <div className="flex items-center gap-2 text-[13px]">
              <button
                className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                onClick={() => {
                  setActiveSource(activeSourceId!);
                }}
                title="Root"
              >
                <Home size={12} />
              </button>
              {currentPath && (
                <button
                  className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  onClick={navigateUp}
                  title="Up one level"
                >
                  <ArrowUp size={12} />
                </button>
              )}
              <ChevronRight size={12} className="text-[var(--text-3)]" />
              <span className="text-[var(--text-2)] font-medium">{activeSource.label}</span>
              {breadcrumbs.map((crumb) => (
                <span key={crumb.path} className="flex items-center gap-1">
                  <ChevronRight size={10} className="text-[var(--text-3)]" />
                  <button
                    className="breadcrumb-link bg-none border-none text-[var(--accent)] cursor-pointer p-0 text-[13px]"
                    onClick={() => navigateToDir(crumb.path)}
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
              <span className="ml-auto text-[12px] text-[var(--text-3)]">
                {filteredFiles.length} item{filteredFiles.length !== 1 ? 's' : ''}
                {filter !== 'all' && ` (filtered)`}
              </span>
            </div>
          </div>
        )}

        {/* Filter & View Toggle */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-2.5 py-1.5">
          <div className="flex items-center gap-1">
            <div className="flex gap-px bg-[var(--bg-3)] rounded-[8px] p-0.5">
              {(['all', 'image', 'video', 'audio', 'model3d', 'json', 'text'] as const).map((f) => (
                <button
                  key={f}
                  className={`inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold text-[var(--text-0)] transition-colors ${filter === f ? 'border-[var(--border-c)] bg-[var(--bg-3)]' : 'border-transparent bg-transparent hover:bg-[var(--bg-3)]'}`}
                  onClick={() => setFilter(f)}
                  style={filter === f ? { background: 'var(--accent)', color: '#fff' } : undefined}
                >
                  {f === 'all' ? 'All' : f === 'model3d' ? '3D' : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
            <div className="ml-auto flex gap-1">
              <button
                className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]${viewMode === 'list' ? ' bg-[var(--bg-3)] text-[var(--text-0)]' : ''}`}
                title="List view"
                onClick={() => setViewMode('list')}
              >
                <List size={14} />
              </button>
              <button
                className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]${viewMode === 'grid' ? ' bg-[var(--bg-3)] text-[var(--text-0)]' : ''}`}
                title="Grid view"
                onClick={() => setViewMode('grid')}
              >
                <Grid3X3 size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Bulk selection toolbar */}
        {selectedPaths.size > 0 && (
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3 py-2">
            <div className="flex items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                Select all
              </label>
              <strong className="text-[13px] ml-2">{selectedPaths.size} selected</strong>
              <div className="ml-auto flex gap-1.5">
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                  onClick={handleBulkDownload}
                  disabled={!selectedFiles.some((f) => f.type === 'file')}
                >
                  <Download size={12} />
                  Download
                </button>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors text-[var(--red)]"
                  onClick={handleBulkDelete}
                >
                  <Trash2 size={12} />
                  Delete
                </button>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={clearSelection}
                >
                  <X size={12} />
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main content area */}
        <div className="flex gap-3.5 flex-1 min-h-[0px] overflow-hidden">
          {/* File listing */}
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                <Folder size={14} />
                {currentPath || (activeSource?.label ?? 'Files')}
              </div>
              {isLoadingFiles && <RefreshCw size={14} className="animate-spin text-[var(--text-2)]" />}
            </div>

            {isLoadingFiles ? (
              <div className="flex-1 flex items-center justify-center text-[var(--text-2)] gap-2">
                <RefreshCw size={16} className="animate-spin" /> Loading...
              </div>
            ) : filesError ? (
              <div className="flex-1 flex items-center justify-center text-[var(--red)] gap-2 p-6">
                <AlertCircle size={16} /> {filesError}
              </div>
            ) : !activeSource?.exists ? (
              <div className="flex-1 flex flex-col items-center justify-center text-[var(--text-2)] p-10 text-center">
                <HardDrive size={40} className="opacity-30 mb-3" />
                <p className="text-[14px] font-semibold mb-1">Source not found</p>
                <p className="text-[13px]">
                  The directory {activeSource?.path} does not exist. Make sure the runtime is installed and has
                  generated some outputs.
                </p>
              </div>
            ) : filteredFiles.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-[var(--text-2)] p-10 text-center">
                <FileX size={40} className="opacity-30 mb-3" />
                <p className="text-[14px] font-semibold mb-1">No files found</p>
                <p className="text-[13px]">
                  {filter !== 'all'
                    ? `No ${filter} files in this directory. Try changing the filter.`
                    : 'This directory is empty. Generate some content first.'}
                </p>
              </div>
            ) : viewMode === 'list' ? (
              /* List View */
              <div className="flex-1 overflow-y-auto">
                <div className="flex flex-col">
                  {filteredFiles.map((file) => (
                    <div
                      key={file.path}
                      className={`flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]${selectedFile?.path === file.path ? ' bg-[var(--bg-2)]' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedPaths.has(file.path)}
                        onChange={() => toggleSelect(file.path)}
                        className="ml-1"
                        aria-label={`Select ${file.name}`}
                      />
                      {/* The row carries a checkbox and its own actions, so the primary action wraps the content. */}
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                        onClick={() =>
                          file.type === 'directory' ? navigateToDir(file.relativePath) : selectFile(file)
                        }
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                          {file.type === 'directory' ? (
                            <Folder size={16} className="text-[var(--accent-2)]" />
                          ) : (
                            getFileIcon(file.mimeCategory)
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[13px] font-semibold">
                            {file.name}
                            {file.type === 'directory' && (
                              <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[10px] text-[var(--text-1)] ml-1.5">
                                dir
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                            {file.type === 'file' && (
                              <>
                                <span>
                                  {file.extension.toUpperCase()} &middot; {formatFileSize(file.size)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 whitespace-nowrap text-[11px] text-[var(--text-2)]">
                          {formatDate(file.modifiedAt)}
                        </div>
                      </button>
                      {file.type === 'file' && (
                        <div className="flex gap-0.5 ml-2">
                          <button
                            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                            title="Download"
                            onClick={() => handleDownload(file)}
                          >
                            <Download size={12} />
                          </button>
                          <button
                            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] text-[var(--red)]"
                            title="Delete"

                            onClick={() => setConfirmDelete(file.path)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* Grid View */
              <div className="flex-1 overflow-y-auto p-3">
                <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                  {filteredFiles.map((file) => (
                    <div
                      key={file.path}
                      className={`rounded-[8px] border bg-[var(--bg-3)] overflow-hidden transition-[border-color] ${selectedFile?.path === file.path ? 'border-[var(--accent)]' : 'border-[var(--border-c)]'}`}
                    >
                      {/* The caption below carries a checkbox, so the primary action wraps the preview. */}
                      <button
                        type="button"
                        className="block w-full cursor-pointer text-left"
                        onClick={() =>
                          file.type === 'directory' ? navigateToDir(file.relativePath) : selectFile(file)
                        }
                      >
                        {file.type === 'directory' ? (
                          <div className="flex items-center justify-center h-[100px] bg-[var(--bg-2)]">
                            <Folder size={36} className="text-[var(--accent-2)] opacity-60" />
                          </div>
                        ) : file.mimeCategory === 'image' ? (
                          <div className="h-[100px] bg-[var(--bg-2)] relative">
                            <img
                              src={getFileUrl(file)}
                              alt={file.name}
                              className="w-full h-full object-cover"
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                                (
                                  e.currentTarget.parentElement!.querySelector('.fallback') as HTMLElement
                                ).style.display = 'flex';
                              }}
                            />
                            <div className="fallback hidden items-center justify-center h-full bg-[var(--bg-2)]">
                              {getFileIconLarge('image')}
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center h-[100px] bg-[var(--bg-2)]">
                            {getFileIconLarge(file.mimeCategory)}
                          </div>
                        )}
                      </button>
                      <div className="px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={selectedPaths.has(file.path)}
                            onChange={() => toggleSelect(file.path)}
                            aria-label={`Select ${file.name}`}
                          />
                          <div className="truncate text-[12px] font-medium text-[var(--text-1)]">{file.name}</div>
                        </div>
                        {file.type === 'file' && (
                          <div className="text-[11px] text-[var(--text-3)]">{formatFileSize(file.size)}</div>
                        )}
                        {file.type === 'directory' && (
                          <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 font-semibold border-[var(--border-c)] bg-[var(--bg-3)] text-[10px] text-[var(--text-1)]">
                            dir
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Preview Panel */}
          {selectedFile && selectedFile.type === 'file' && (
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex h-fit max-h-full w-[320px] shrink-0 flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  <Eye size={14} />
                  Preview
                </div>
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  onClick={() => selectFile(null)}
                  title="Close"
                >
                  &times;
                </button>
              </div>

              {/* Image Preview */}
              {selectedFile.mimeCategory === 'image' && (
                <div className="p-3">
                  <img
                    src={getFileUrl(selectedFile)}
                    alt={selectedFile.name}
                    className="w-full rounded-[8px] max-h-[240px] object-contain"
                  />
                </div>
              )}

              {/* Video Preview */}
              {selectedFile.mimeCategory === 'video' && (
                <div className="p-3">
                  <video controls className="w-full rounded-[8px] max-h-[200px]" src={getFileUrl(selectedFile)}>
                    Your browser does not support the video tag.
                  </video>
                </div>
              )}

              {/* Audio Preview */}
              {selectedFile.mimeCategory === 'audio' && (
                <div className="p-3">
                  <audio controls className="w-full" src={getFileUrl(selectedFile)}>
                    Your browser does not support the audio tag.
                  </audio>
                </div>
              )}

              {/* 3D Model Preview — interactive for glb/gltf, download card otherwise */}
              {selectedFile.mimeCategory === 'model3d' && (
                <div className="p-3">
                  {isViewable3DFormat(selectedFile.extension.replace(/^\./, '').toLowerCase()) ? (
                    <Model3DViewer
                      src={getFileUrl(selectedFile)}
                      alt={selectedFile.name}
                      className="w-full h-[240px] rounded-[8px] bg-[var(--bg-2)]"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] p-6 text-center">
                      <Box size={32} className="opacity-40" />
                      <span className="text-[12px] text-[var(--text-2)]">
                        {selectedFile.extension.toUpperCase()} can&apos;t be previewed in the browser. Download it to
                        open in your 3D editor.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* JSON/Text Preview */}
              {(selectedFile.mimeCategory === 'json' || selectedFile.mimeCategory === 'text') && (
                <div className="flex-1 overflow-auto p-3">
                  {isLoadingPreview ? (
                    <div className="text-[var(--text-2)] p-3 text-center">
                      <RefreshCw size={14} className="animate-spin" /> Loading...
                    </div>
                  ) : (
                    <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-all rounded-[6px] bg-[var(--bg-2)] p-2.5 text-[11px] leading-[1.5] text-[var(--text-1)] m-0">
                      {typeof previewContent === 'string' ? previewContent : JSON.stringify(previewContent, null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {/* File metadata */}
              {/* File metadata */}
              <div className="flex flex-col gap-2 border-t border-[var(--border-c)] p-4 pt-3">
                <Field label="Name">
                  <div className="text-[12px] text-[var(--text-1)] break-all">{selectedFile.name}</div>
                </Field>
                <Field label="Size">
                  <div className="text-[12px] text-[var(--text-1)]">{formatFileSize(selectedFile.size)}</div>
                </Field>
                <Field label="Modified">
                  <div className="text-[12px] text-[var(--text-1)]">{formatDate(selectedFile.modifiedAt)}</div>
                </Field>
                <Field label="Path">
                  <div className="text-[11px] text-[var(--text-2)] break-all">{selectedFile.relativePath}</div>
                </Field>

                {/* Actions */}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] flex-1"
                    onClick={() => handleDownload(selectedFile)}
                  >
                    <Download size={12} />
                    Download
                  </button>
                  {selectedFile.mimeCategory === 'model3d' && (
                    <button
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
                      onClick={() => openInModel3DPanel(selectedFile)}
                      title="Open in the 3D Models panel"
                    >
                      <Box size={12} />
                      3D Studio
                    </button>
                  )}
                  {selectedFile.mimeCategory === 'image' && (
                    <button
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
                      onClick={() => openInImagePanel(selectedFile)}
                      title="Open in the Image panel"
                    >
                      <ImageIcon size={12} />
                      Image Studio
                    </button>
                  )}
                  {selectedFile.mimeCategory === 'video' && (
                    <button
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
                      onClick={() => openInVideoPanel(selectedFile)}
                      title="Open in the Video panel"
                    >
                      <Film size={12} />
                      Video Studio
                    </button>
                  )}
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
                    onClick={() => window.open(getFileUrl(selectedFile), '_blank')}
                    title="Open in new tab"
                  >
                    <ExternalLink size={12} />
                  </button>
                  <button
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors text-[var(--red)]"
                    onClick={() => setConfirmDelete(selectedFile.path)}
                    title="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <Dialog.Root
          open
          onOpenChange={(next) => {
            if (!next) setConfirmDelete(null);
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  <AlertCircle size={14} className="text-[var(--red)]" />
                  Confirm Delete
                </Dialog.Title>
                <Dialog.Description className="sr-only">Deleting a stored file cannot be undone.</Dialog.Description>
              </div>
              <div className="p-4 flex flex-col gap-3">
                <p className="text-[13px] text-[var(--text-1)]">
                  Are you sure you want to delete this file? This action cannot be undone.
                </p>
                <div className="text-[12px] text-[var(--text-2)] bg-[var(--bg-2)] p-2 rounded-[6px]">
                  {confirmDelete}
                </div>
                <div className="flex gap-2 justify-end">
                  <Dialog.Close asChild>
                    <button className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors">
                      Cancel
                    </button>
                  </Dialog.Close>
                  <button
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--red)] px-3 text-[13px] font-semibold text-white transition-colors"
                    onClick={() => {
                      const file = files.find((f) => f.path === confirmDelete);
                      if (file) handleDeleteConfirm(file);
                    }}
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                </div>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {dialog.dialog}
    </div>
  );
}
