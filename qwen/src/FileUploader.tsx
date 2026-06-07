import React, { useState, useRef, useCallback, useEffect } from 'react';
import { uploadFile, UploadProgressEvent } from './uploadApi';

/**
 * 单个文件的上传状态
 */
type UploadStatus = 'pending' | 'uploading' | 'success' | 'error';

/**
 * 文件列表项
 */
interface FileItem {
  id: string;
  file: File;
  status: UploadStatus;
  progress: number;
  errorMessage: string;
}

/**
 * 整体上传队列状态
 */
type QueueStatus = 'idle' | 'uploading' | 'done';

interface FileUploaderProps {
  /** 允许的文件类型，默认接受所有文件 */
  accept?: string;
  /** 最大文件大小（字节），默认 10MB */
  maxSize?: number;
  /** 全部上传完成回调（包含每个文件的成功/失败信息） */
  onComplete?: (results: Array<{ fileName: string; success: boolean; url?: string; error?: string }>) => void;
  /** 单个文件上传成功回调 */
  onSuccess?: (result: { url: string; fileName: string; size: number }) => void;
  /** 单个文件上传失败回调 */
  onError?: (error: string, fileName: string) => void;
}

let fileIdCounter = 0;
function generateFileId(): string {
  return `file_${++fileIdCounter}_${Date.now()}`;
}

/**
 * FileUploader 组件 —— 多文件队列上传
 *
 * 修复说明：
 * -----------------------------------------------------------------------
 * Bug：当用户选择多个文件后，如果某个文件上传失败，整个上传队列会卡住，
 * 后续文件无法继续上传。
 *
 * 根本原因：原实现中使用 await 串行上传，但未对单个文件的错误做 try/catch
 * 隔离，导致一个文件的 reject 直接中断了整个上传流程。
 *
 * 修复方式：
 *  1. 为每个文件维护独立的状态（progress / status / errorMessage）
 *  2. 在队列循环中为每个文件独立 try/catch，失败时标记该文件为 error，
 *     但继续处理队列中的下一个文件
 *  3. 上传完成后在 UI 上正确展示每个文件的成功/失败状态及失败原因
 *  4. 空文件列表时展示友好的初始提示
 * -----------------------------------------------------------------------
 */
export function FileUploader({
  accept,
  maxSize = 10 * 1024 * 1024,
  onComplete,
  onSuccess,
  onError,
}: FileUploaderProps) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [queueStatus, setQueueStatus] = useState<QueueStatus>('idle');
  const [isDragging, setIsDragging] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const autoUploadRef = useRef(false);
  // 始终指向最新 files 的 ref，解决 handleUpload 闭包捕获陈旧 state 的问题
  const filesRef = useRef<FileItem[]>(files);
  filesRef.current = files;

  // ---------------------------------------------------------------------------
  // 更新单个文件状态的辅助函数
  // ---------------------------------------------------------------------------
  const updateFile = useCallback((id: string, updates: Partial<FileItem>) => {
    setFiles(prev => prev.map(f => f.id === id ? { ...f, ...updates } : f));
  }, []);

  // ---------------------------------------------------------------------------
  // 文件选择（支持多文件）
  // ---------------------------------------------------------------------------
  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selectedFiles = e.target.files;
      if (!selectedFiles || selectedFiles.length === 0) return;

      const newItems: FileItem[] = [];
      const errors: string[] = [];

      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        // 校验文件大小
        if (file.size > maxSize) {
          const maxMB = (maxSize / (1024 * 1024)).toFixed(0);
          errors.push(`"${file.name}" 超过大小限制（最大 ${maxMB}MB）`);
          continue;
        }
        newItems.push({
          id: generateFileId(),
          file,
          status: 'pending',
          progress: 0,
          errorMessage: '',
        });
      }

      if (errors.length > 0) {
        for (const err of errors) {
          onError?.(err, '');
        }
      }

      setFiles(prev => [
        ...prev.filter(f => f.status === 'pending' || f.status === 'uploading'),
        ...newItems,
      ]);
      setQueueStatus('idle');

      // 重置 input，以便可以再次选择相同的文件
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    [maxSize, onError]
  );

  // ---------------------------------------------------------------------------
  // 拖拽事件处理
  // ---------------------------------------------------------------------------
  const addFiles = useCallback(
    (fileList: FileList) => {
      const newItems: FileItem[] = [];
      const errors: string[] = [];

      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        if (file.size > maxSize) {
          const maxMB = (maxSize / (1024 * 1024)).toFixed(0);
          errors.push(`"${file.name}" 超过大小限制（最大 ${maxMB}MB）`);
          continue;
        }
        newItems.push({
          id: generateFileId(),
          file,
          status: 'pending',
          progress: 0,
          errorMessage: '',
        });
      }

      if (errors.length > 0) {
        for (const err of errors) {
          onError?.(err, '');
        }
      }

      if (newItems.length > 0) {
        // 新增文件时，清除已完成（success）和已失败（error）的旧条目，
        // 避免旧文件的进度/状态残留在界面上造成视觉混乱
        setFiles(prev => [
          ...prev.filter(f => f.status === 'pending' || f.status === 'uploading'),
          ...newItems,
        ]);
        setQueueStatus('idle');
      }

      return newItems.length;
    },
    [maxSize, onError]
  );

  const handleDragEnter = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      dragCounterRef.current = 0;

      if (queueStatus === 'uploading') return;

      const droppedFiles = e.dataTransfer.files;
      if (!droppedFiles || droppedFiles.length === 0) return;

      const added = addFiles(droppedFiles);
      if (added > 0) {
        autoUploadRef.current = true;
      }
    },
    [queueStatus, addFiles]
  );

  // ---------------------------------------------------------------------------
  // 开始上传队列
  // ---------------------------------------------------------------------------
  const handleUpload = useCallback(async () => {
    // 从 ref 读取最新的 files，避免 useCallback 闭包捕获陈旧 state
    const currentFiles = filesRef.current;
    const pendingFiles = currentFiles.filter(f => f.status === 'pending');
    if (pendingFiles.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setQueueStatus('uploading');

    const results: Array<{ fileName: string; success: boolean; url?: string; error?: string }> = [];

    for (const item of pendingFiles) {
      // 检查是否已被取消
      if (controller.signal.aborted) break;

      // 标记当前文件为上传中
      updateFile(item.id, { status: 'uploading', progress: 0, errorMessage: '' });

      try {
        const result = await uploadFile({
          file: item.file,
          signal: controller.signal,
          onProgress: (event: UploadProgressEvent) => {
            const { loaded, total } = event;
            if (!total || total <= 0) {
              updateFile(item.id, { progress: 100 });
              return;
            }
            const percent = Math.min(100, Math.round((loaded / total) * 100));
            updateFile(item.id, { progress: percent });
          },
        });

        // 上传成功：将 progress 重置为 0，避免成功后进度条残留 100%
        updateFile(item.id, { status: 'success', progress: 0 });
        results.push({ fileName: item.file.name, success: true, url: result.url });
        onSuccess?.(result);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // 用户取消了整个队列，将当前及后续文件标记回 pending
          updateFile(item.id, { status: 'pending', progress: 0 });
          break;
        }
        // 单个文件上传失败 —— 标记错误但不中断队列，同时重置 progress
        const msg = err instanceof Error ? err.message : '上传失败，请稍后重试';
        updateFile(item.id, { status: 'error', progress: 0, errorMessage: msg });
        results.push({ fileName: item.file.name, success: false, error: msg });
        onError?.(msg, item.file.name);
        // 继续上传下一个文件，不 break
      }
    }

    abortControllerRef.current = null;
    setQueueStatus('done');
    onComplete?.(results);
    // 移除 files 依赖，改用 filesRef 读取最新值，避免闭包陈旧问题
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateFile, onSuccess, onError, onComplete]);

  // ---------------------------------------------------------------------------
  // 拖拽添加文件后自动触发上传
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (autoUploadRef.current && queueStatus === 'idle' && files.some(f => f.status === 'pending')) {
      autoUploadRef.current = false;
      handleUpload();
    }
  }, [files, queueStatus, handleUpload]);

  // ---------------------------------------------------------------------------
  // 取消上传
  // ---------------------------------------------------------------------------
  const handleCancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setQueueStatus('idle');
  }, []);

  // ---------------------------------------------------------------------------
  // 重试单个失败的文件
  // ---------------------------------------------------------------------------
  const handleRetryOne = useCallback((id: string) => {
    updateFile(id, { status: 'pending', progress: 0, errorMessage: '' });
  }, [updateFile]);

  // ---------------------------------------------------------------------------
  // 移除单个文件
  // ---------------------------------------------------------------------------
  const handleRemoveOne = useCallback((id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
  }, []);

  // ---------------------------------------------------------------------------
  // 重试所有失败的文件
  // ---------------------------------------------------------------------------
  const handleRetryAll = useCallback(() => {
    setFiles(prev => prev.map(f =>
      f.status === 'error' ? { ...f, status: 'pending' as UploadStatus, progress: 0, errorMessage: '' } : f
    ));
    setQueueStatus('idle');
  }, []);

  // ---------------------------------------------------------------------------
  // 清空文件列表
  // ---------------------------------------------------------------------------
  const handleClearAll = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setFiles([]);
    setQueueStatus('idle');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  // ---------------------------------------------------------------------------
  // 格式化文件大小
  // ---------------------------------------------------------------------------
  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  // ---------------------------------------------------------------------------
  // 统计
  // ---------------------------------------------------------------------------
  const successCount = files.filter(f => f.status === 'success').length;
  const errorCount = files.filter(f => f.status === 'error').length;
  const pendingCount = files.filter(f => f.status === 'pending').length;
  const hasFiles = files.length > 0;

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------
  return (
    <div
      className="file-uploader"
      style={{
        ...styles.container,
        ...(isDragging ? styles.containerDragging : {}),
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* 文件选择区域 */}
      <div style={styles.selectArea}>
        <input
          ref={fileInputRef}
          type="file"
          accept={accept}
          multiple
          onChange={handleFileSelect}
          style={styles.fileInput}
          id="file-upload-input"
          disabled={queueStatus === 'uploading'}
        />
        <label
          htmlFor="file-upload-input"
          style={{
            ...styles.fileLabel,
            opacity: queueStatus === 'uploading' ? 0.5 : 1,
            cursor: queueStatus === 'uploading' ? 'not-allowed' : 'pointer',
          }}
        >
          选择文件
        </label>
        {hasFiles && (
          <span style={styles.fileCount}>已选择 {files.length} 个文件</span>
        )}
      </div>

      {/* 空文件列表初始状态 */}
      {!hasFiles && (
        <div style={{
          ...styles.emptyState,
          ...(isDragging ? styles.emptyStateDragging : {}),
        }}>
          <div style={styles.emptyIcon}>&#128193;</div>
          <div style={styles.emptyText}>{isDragging ? '松开鼠标上传文件' : '暂无文件'}</div>
          <div style={styles.emptyHint}>点击上方按钮选择文件，或拖拽文件到此处</div>
        </div>
      )}

      {/* 文件列表 */}
      {hasFiles && (
        <div style={styles.fileList}>
          {files.map(item => (
            <div key={item.id} style={styles.fileRow}>
              {/* 文件信息 */}
              <div style={styles.fileInfo}>
                <span style={styles.fileName} title={item.file.name}>
                  {item.file.name}
                </span>
                <span style={styles.fileSize}>{formatSize(item.file.size)}</span>
              </div>

              {/* 进度条（仅上传中时显示） */}
              {item.status === 'uploading' && (
                <div style={styles.progressWrapper}>
                  <div style={styles.progressBar}>
                    <div
                      style={{
                        ...styles.progressFill,
                        width: `${item.progress}%`,
                        backgroundColor: '#1890ff',
                      }}
                      role="progressbar"
                      aria-valuenow={item.progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    />
                  </div>
                  <span style={styles.progressText}>{item.progress}%</span>
                </div>
              )}

              {/* 状态标签 */}
              <div style={styles.statusRow}>
                {item.status === 'pending' && (
                  <span style={styles.statusPending}>等待上传</span>
                )}
                {item.status === 'uploading' && (
                  <span style={styles.statusUploading}>上传中...</span>
                )}
                {item.status === 'success' && (
                  <span style={styles.statusSuccess}>上传成功</span>
                )}
                {item.status === 'error' && (
                  <div style={styles.statusErrorWrapper}>
                    <span style={styles.statusError}>上传失败</span>
                    {item.errorMessage && (
                      <span style={styles.errorReason} title={item.errorMessage}>
                        {item.errorMessage}
                      </span>
                    )}
                  </div>
                )}

                {/* 单文件操作 */}
                {item.status === 'error' && queueStatus !== 'uploading' && (
                  <button
                    onClick={() => handleRetryOne(item.id)}
                    style={styles.smallBtn}
                  >
                    重试
                  </button>
                )}
                {queueStatus !== 'uploading' && (
                  <button
                    onClick={() => handleRemoveOne(item.id)}
                    style={styles.smallBtnDanger}
                  >
                    移除
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 上传完成后的统计摘要 */}
      {queueStatus === 'done' && hasFiles && (
        <div style={styles.summaryBox}>
          上传完成：{successCount} 个成功
          {errorCount > 0 && <span style={{ color: '#cf1322' }}>，{errorCount} 个失败</span>}
        </div>
      )}

      {/* 操作按钮 */}
      <div style={styles.actions}>
        {queueStatus === 'idle' && pendingCount > 0 && (
          <button onClick={handleUpload} style={styles.uploadBtn}>
            开始上传（{pendingCount} 个文件）
          </button>
        )}

        {queueStatus === 'uploading' && (
          <button onClick={handleCancel} style={styles.cancelBtn}>
            取消上传
          </button>
        )}

        {queueStatus === 'done' && errorCount > 0 && (
          <button onClick={handleRetryAll} style={styles.uploadBtn}>
            重试失败文件（{errorCount} 个）
          </button>
        )}

        {hasFiles && queueStatus !== 'uploading' && (
          <button onClick={handleClearAll} style={styles.resetBtn}>
            清空列表
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 内联样式
// ---------------------------------------------------------------------------
const styles: Record<string, React.CSSProperties> = {
  container: {
    maxWidth: 560,
    padding: 24,
    border: '2px solid #d9d9d9',
    borderRadius: 8,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    transition: 'border-color 0.2s ease, background-color 0.2s ease',
  },
  containerDragging: {
    borderColor: '#1890ff',
    backgroundColor: '#e6f7ff',
  },
  selectArea: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  fileInput: {
    display: 'none',
  },
  fileLabel: {
    padding: '8px 16px',
    border: '1px solid #1890ff',
    borderRadius: 4,
    color: '#1890ff',
    cursor: 'pointer',
    fontSize: 14,
  },
  fileCount: {
    color: '#888',
    fontSize: 13,
  },
  // 空文件列表
  emptyState: {
    textAlign: 'center' as const,
    padding: '32px 16px',
    border: '2px dashed #d9d9d9',
    borderRadius: 8,
    marginBottom: 16,
    transition: 'border-color 0.2s ease, background-color 0.2s ease',
  },
  emptyStateDragging: {
    borderColor: '#1890ff',
    backgroundColor: '#e6f7ff',
  },
  emptyIcon: {
    fontSize: 40,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 16,
    color: '#333',
    marginBottom: 4,
  },
  emptyHint: {
    fontSize: 13,
    color: '#999',
  },
  // 文件列表
  fileList: {
    marginBottom: 16,
    border: '1px solid #f0f0f0',
    borderRadius: 4,
    overflow: 'hidden',
  },
  fileRow: {
    padding: '10px 12px',
    borderBottom: '1px solid #f0f0f0',
  },
  fileInfo: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  fileName: {
    fontSize: 14,
    color: '#333',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const,
    maxWidth: '70%',
  },
  fileSize: {
    color: '#888',
    fontSize: 12,
    flexShrink: 0,
  },
  progressWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  progressBar: {
    flex: 1,
    height: 6,
    backgroundColor: '#f0f0f0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
    transition: 'width 0.2s ease',
  },
  progressText: {
    minWidth: 36,
    fontSize: 12,
    color: '#333',
    textAlign: 'right' as const,
  },
  statusRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap' as const,
  },
  statusPending: {
    fontSize: 12,
    color: '#999',
  },
  statusUploading: {
    fontSize: 12,
    color: '#1890ff',
  },
  statusSuccess: {
    fontSize: 12,
    color: '#52c41a',
    fontWeight: 500,
  },
  statusError: {
    fontSize: 12,
    color: '#cf1322',
    fontWeight: 500,
  },
  statusErrorWrapper: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  errorReason: {
    fontSize: 11,
    color: '#ff7875',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const,
  },
  smallBtn: {
    padding: '2px 8px',
    fontSize: 12,
    color: '#1890ff',
    border: '1px solid #1890ff',
    borderRadius: 3,
    backgroundColor: '#fff',
    cursor: 'pointer',
    marginLeft: 'auto',
  },
  smallBtnDanger: {
    padding: '2px 8px',
    fontSize: 12,
    color: '#999',
    border: '1px solid #d9d9d9',
    borderRadius: 3,
    backgroundColor: '#fff',
    cursor: 'pointer',
  },
  summaryBox: {
    padding: '8px 12px',
    backgroundColor: '#f6ffed',
    border: '1px solid #b7eb8f',
    borderRadius: 4,
    color: '#389e0d',
    fontSize: 13,
    marginBottom: 16,
  },
  actions: {
    display: 'flex',
    gap: 8,
  },
  uploadBtn: {
    padding: '8px 20px',
    backgroundColor: '#1890ff',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 14,
  },
  cancelBtn: {
    padding: '8px 20px',
    backgroundColor: '#fff',
    color: '#ff4d4f',
    border: '1px solid #ff4d4f',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 14,
  },
  resetBtn: {
    padding: '8px 20px',
    backgroundColor: '#fff',
    color: '#333',
    border: '1px solid #d9d9d9',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 14,
  },
};

export default FileUploader;
