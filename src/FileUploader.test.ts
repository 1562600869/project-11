/**
 * FileUploader 单元测试
 *
 * 重点验证：
 * 1. onProgress 百分比计算的正确性
 * 2. 多文件队列上传中单个文件失败不阻塞后续文件
 * 3. 取消、空文件等边界场景
 */

import { uploadFile, UploadProgressEvent } from './uploadApi';

// ---------------------------------------------------------------------------
// 辅助：创建指定大小的模拟 File 对象
// ---------------------------------------------------------------------------
function createMockFile(sizeInBytes: number, name = 'test.bin'): File {
  const content = new Uint8Array(sizeInBytes);
  return new File([content], name, { type: 'application/octet-stream' });
}

// ---------------------------------------------------------------------------
// 辅助：收集进度事件
// ---------------------------------------------------------------------------
function collectProgress(): {
  events: UploadProgressEvent[];
  onProgress: (e: UploadProgressEvent) => void;
} {
  const events: UploadProgressEvent[] = [];
  return {
    events,
    onProgress: (e: UploadProgressEvent) => events.push({ ...e }),
  };
}

// ---------------------------------------------------------------------------
// 百分比计算函数（与 FileUploader.tsx 中的逻辑一致）
// ---------------------------------------------------------------------------
function calcPercent(event: UploadProgressEvent): number {
  if (!event.total || event.total <= 0) return 100;
  return Math.min(100, Math.round((event.loaded / event.total) * 100));
}

// ============================== 测试框架 ===================================

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${message}`);
  } else {
    failed++;
    console.error(`  ❌ ${message}`);
  }
}

// ---------------------------------------------------------------------------
// 测试 1：百分比计算公式验证
// ---------------------------------------------------------------------------
function testPercentFormula() {
  console.log('\n📦 测试 1：百分比计算公式');

  const cases: Array<{ loaded: number; total: number; expected: number }> = [
    { loaded: 0, total: 100, expected: 0 },
    { loaded: 25, total: 100, expected: 25 },
    { loaded: 50, total: 100, expected: 50 },
    { loaded: 75, total: 100, expected: 75 },
    { loaded: 100, total: 100, expected: 100 },
    { loaded: 1024, total: 2048, expected: 50 },
    { loaded: 2048, total: 2048, expected: 100 },
    { loaded: 1, total: 3, expected: 33 },
    { loaded: 2, total: 3, expected: 67 },
  ];

  for (const { loaded, total, expected } of cases) {
    const result = calcPercent({ loaded, total });
    assert(
      result === expected,
      `loaded=${loaded}, total=${total} → ${result}%（期望: ${expected}%）`
    );
  }
}

// ---------------------------------------------------------------------------
// 测试 2：total 为 0 时的防护
// ---------------------------------------------------------------------------
function testZeroTotalGuard() {
  console.log('\n📦 测试 2：total=0 防护');

  assert(calcPercent({ loaded: 0, total: 0 }) === 100, 'total=0 → 100%');
  assert(calcPercent({ loaded: 0, total: -1 }) === 100, 'total=-1 → 100%');
}

// ---------------------------------------------------------------------------
// 测试 3：正常上传 —— 进度从 0 增长到 100
// ---------------------------------------------------------------------------
async function testNormalUpload() {
  console.log('\n📦 测试 3：正常上传进度计算');

  const file = createMockFile(1024 * 100, 'normal.bin'); // 100KB
  const { events, onProgress } = collectProgress();

  await uploadFile({ file, onProgress });

  assert(events.length > 0, `收到 ${events.length} 个进度事件`);

  let prevPercent = 0;
  for (const evt of events) {
    const percent = calcPercent(evt);
    assert(percent >= prevPercent, `进度单调递增: ${prevPercent}% → ${percent}%`);
    assert(percent <= 100, `进度不超过 100%: ${percent}%`);
    prevPercent = percent;
  }

  const lastPercent = calcPercent(events[events.length - 1]);
  assert(lastPercent === 100, `最终进度为 100%（实际: ${lastPercent}%）`);
}

// ---------------------------------------------------------------------------
// 测试 4：loaded 不超过 total
// ---------------------------------------------------------------------------
async function testLoadedNotExceedTotal() {
  console.log('\n📦 测试 4：loaded 不超过 total');

  const file = createMockFile(1024 * 50, 'check.bin'); // 50KB
  const { events, onProgress } = collectProgress();

  await uploadFile({ file, onProgress });

  for (const evt of events) {
    assert(
      evt.loaded <= evt.total,
      `loaded(${evt.loaded}) <= total(${evt.total})`
    );
  }
}

// ---------------------------------------------------------------------------
// 测试 5：取消上传
// ---------------------------------------------------------------------------
async function testCancelUpload() {
  console.log('\n📦 测试 5：取消上传');

  const file = createMockFile(1024 * 1024, 'cancel.bin'); // 1MB
  const controller = new AbortController();

  let lastPercent = 0;
  const onProgress = (e: UploadProgressEvent) => {
    lastPercent = calcPercent(e);
  };

  setTimeout(() => controller.abort(), 200);

  try {
    await uploadFile({ file, onProgress, signal: controller.signal });
    assert(false, '应该抛出 AbortError');
  } catch (err: unknown) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    assert(isAbort, `抛出 AbortError（实际: ${(err as Error)?.name ?? err}）`);
    assert(lastPercent < 100, `取消时进度未到 100%（实际: ${lastPercent}%）`);
  }
}

// ---------------------------------------------------------------------------
// 测试 6：空文件
// ---------------------------------------------------------------------------
async function testEmptyFile() {
  console.log('\n📦 测试 6：空文件（total=0 边界情况）');

  const file = createMockFile(0, 'empty.bin');
  const { events, onProgress } = collectProgress();

  await uploadFile({ file, onProgress });

  if (events.length > 0) {
    const lastEvt = events[events.length - 1];
    const percent = calcPercent(lastEvt);
    assert(percent === 100, `空文件进度直接为 100%（实际: ${percent}%）`);
  } else {
    assert(true, '空文件瞬间完成，无进度事件');
  }
}

// ---------------------------------------------------------------------------
// 测试 7：多文件队列 —— 全部成功
// ---------------------------------------------------------------------------
async function testMultiFileAllSuccess() {
  console.log('\n📦 测试 7：多文件队列上传 —— 全部成功');

  const files = [
    createMockFile(1024 * 50, 'doc1.pdf'),
    createMockFile(1024 * 80, 'doc2.pdf'),
    createMockFile(1024 * 30, 'doc3.pdf'),
  ];

  const results: Array<{ fileName: string; success: boolean }> = [];

  // 模拟队列上传逻辑（与 FileUploader 组件中一致）
  for (const file of files) {
    try {
      const result = await uploadFile({ file, onProgress: () => {} });
      results.push({ fileName: result.fileName, success: true });
    } catch {
      results.push({ fileName: file.name, success: false });
    }
  }

  assert(results.length === 3, `处理了 ${results.length} 个文件（期望 3）`);
  assert(
    results.every(r => r.success),
    `全部上传成功: ${results.map(r => `${r.fileName}=${r.success}`).join(', ')}`
  );
}

// ---------------------------------------------------------------------------
// 测试 8：多文件队列 —— 部分失败不阻塞后续文件
// ---------------------------------------------------------------------------
async function testMultiFilePartialFailure() {
  console.log('\n📦 测试 8：多文件队列上传 —— 失败不阻塞队列');

  // 文件名包含 "fail" 的会模拟失败
  const files = [
    createMockFile(1024 * 50, 'good1.pdf'),
    createMockFile(1024 * 80, 'fail_bad.pdf'),  // 会失败
    createMockFile(1024 * 30, 'good2.pdf'),
    createMockFile(1024 * 60, 'fail_error.pdf'), // 会失败
    createMockFile(1024 * 40, 'good3.pdf'),
  ];

  const results: Array<{ fileName: string; success: boolean; error?: string }> = [];

  // 模拟队列：逐个上传，失败时 catch 并继续
  for (const file of files) {
    try {
      const result = await uploadFile({ file, onProgress: () => {} });
      results.push({ fileName: result.fileName, success: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'unknown error';
      results.push({ fileName: file.name, success: false, error: msg });
      // 不 break，继续下一个文件
    }
  }

  assert(results.length === 5, `处理了全部 ${results.length} 个文件（期望 5，证明队列未中断）`);

  // good1.pdf 应该成功
  assert(results[0].success === true, `good1.pdf 上传成功`);
  // fail_bad.pdf 应该失败
  assert(results[1].success === false, `fail_bad.pdf 上传失败（符合预期）`);
  assert(!!results[1].error, `fail_bad.pdf 有错误信息: "${results[1].error}"`);
  // good2.pdf 应该成功（证明队列没有被 fail_bad 阻塞）
  assert(results[2].success === true, `good2.pdf 上传成功（队列未被阻塞）`);
  // fail_error.pdf 应该失败
  assert(results[3].success === false, `fail_error.pdf 上传失败（符合预期）`);
  // good3.pdf 应该成功（证明队列没有被 fail_error 阻塞）
  assert(results[4].success === true, `good3.pdf 上传成功（队列未被阻塞）`);
}

// ---------------------------------------------------------------------------
// 测试 9：失败文件包含错误原因
// ---------------------------------------------------------------------------
async function testFailureHasErrorMessage() {
  console.log('\n📦 测试 9：失败文件包含具体错误原因');

  const file = createMockFile(1024 * 100, 'fail_test.pdf');

  try {
    await uploadFile({ file, onProgress: () => {} });
    assert(false, '应该抛出错误');
  } catch (err: unknown) {
    assert(err instanceof Error, '错误类型为 Error');
    assert(
      (err as Error).message.length > 0,
      `错误信息非空: "${(err as Error).message}"`
    );
    assert(
      (err as Error).message.includes('fail_test.pdf'),
      `错误信息包含文件名`
    );
  }
}

// ---------------------------------------------------------------------------
// 运行所有测试
// ---------------------------------------------------------------------------
async function runAllTests() {
  console.log('🚀 开始运行 FileUploader 测试\n');
  console.log('='.repeat(60));

  // 同步测试
  testPercentFormula();
  testZeroTotalGuard();

  // 异步测试
  await testNormalUpload();
  await testLoadedNotExceedTotal();
  await testCancelUpload();
  await testEmptyFile();
  await testMultiFileAllSuccess();
  await testMultiFilePartialFailure();
  await testFailureHasErrorMessage();

  console.log('\n' + '='.repeat(60));
  console.log(`\n📊 测试结果: ${passed} 通过, ${failed} 失败\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('测试运行失败:', err);
  process.exit(1);
});
