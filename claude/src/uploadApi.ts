/**
 * 文件上传 API 模拟模块
 */

export interface UploadProgressEvent {
  /** 已上传的字节数 */
  loaded: number;
  /** 文件总字节数 */
  total: number;
}

export interface UploadOptions {
  file: File;
  onProgress?: (event: UploadProgressEvent) => void;
  signal?: AbortSignal;
}

export interface UploadResult {
  url: string;
  fileName: string;
  size: number;
}

/**
 * 模拟文件上传 API
 * 通过 XMLHttpRequest 风格的分块上传模拟进度事件
 *
 * 模拟失败规则：
 * - 文件名包含 "fail" 时，在上传到约 30%-60% 时触发服务端错误
 * - 其他文件正常上传
 */
export function uploadFile(options: UploadOptions): Promise<UploadResult> {
  const { file, onProgress, signal } = options;
  const totalSize = file.size;
  const chunkSize = Math.max(totalSize / 10, 64 * 1024); // 分10块或最小64KB

  // 判断是否需要模拟失败
  const shouldFail = file.name.toLowerCase().includes('fail');
  // 失败触发点：上传到 30%-60% 之间
  const failAtPercent = shouldFail ? 0.3 + Math.random() * 0.3 : Infinity;

  return new Promise((resolve, reject) => {
    let uploaded = 0;

    // 检查是否已取消
    if (signal?.aborted) {
      reject(new DOMException('Upload aborted', 'AbortError'));
      return;
    }

    const simulateChunk = () => {
      if (signal?.aborted) {
        reject(new DOMException('Upload aborted', 'AbortError'));
        return;
      }

      const remaining = totalSize - uploaded;
      const chunk = Math.min(chunkSize, remaining);
      uploaded += chunk;

      if (onProgress) {
        onProgress({
          loaded: uploaded,
          total: totalSize,
        });
      }

      // 模拟服务端错误
      if (shouldFail && totalSize > 0 && uploaded / totalSize >= failAtPercent) {
        reject(new Error(`服务器拒绝了文件 "${file.name}"：文件格式不支持`));
        return;
      }

      if (uploaded >= totalSize) {
        // 空文件且需要失败的情况
        if (shouldFail) {
          reject(new Error(`服务器拒绝了文件 "${file.name}"：文件格式不支持`));
          return;
        }
        resolve({
          url: `https://example.com/uploads/${file.name}`,
          fileName: file.name,
          size: totalSize,
        });
      } else {
        // 模拟网络延迟 (50-150ms per chunk)
        setTimeout(simulateChunk, 50 + Math.random() * 100);
      }
    };

    // 监听取消信号
    signal?.addEventListener('abort', () => {
      reject(new DOMException('Upload aborted', 'AbortError'));
    });

    // 开始上传
    setTimeout(simulateChunk, 100);
  });
}
