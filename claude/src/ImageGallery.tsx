import React, { useState, useEffect, useRef, useCallback } from 'react';
import { fetchImages, ImageItem } from './imageApi';

/**
 * 骨架屏组件 - 图片加载占位
 */
function SkeletonCard() {
  return (
    <div
      style={{
        width: '100%',
        aspectRatio: '4/3',
        backgroundColor: '#e0e0e0',
        borderRadius: 8,
        animation: 'pulse 1.5s ease-in-out infinite',
      }}
    />
  );
}

/**
 * 图片画廊组件 - 支持无限滚动加载
 *
 * 修复的 bug：
 * 1. IntersectionObserver 回调触发多次重复请求 - 使用 loading 状态和 ref 防止重复
 * 2. 新加载的图片覆盖已有列表 - 使用函数式 setState 追加数据
 * 3. 加载中状态提示 - 显示骨架屏
 * 4. 全部加载完成后停止触发请求 - 检查 hasMore 标志
 */
export function ImageGallery() {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false); // 防止重复请求的 ref

  /**
   * 加载更多图片
   */
  const loadMore = useCallback(async () => {
    // 防止重复请求：使用 ref 立即标记
    if (loadingRef.current || !hasMore) {
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await fetchImages(page);

      // 修复：使用函数式 setState 追加数据，而不是覆盖
      setImages((prev) => [...prev, ...result.images]);
      setHasMore(result.hasMore);
      setPage((prev) => prev + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }, [page, hasMore]);

  /**
   * 初始加载
   */
  useEffect(() => {
    loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 设置 IntersectionObserver
   */
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        // 修复：只在可见且未在加载中时触发
        if (entries[0].isIntersecting && !loadingRef.current && hasMore) {
          loadMore();
        }
      },
      { threshold: 0.1 }
    );

    observerRef.current = observer;

    const currentLoadMore = loadMoreRef.current;
    if (currentLoadMore) {
      observer.observe(currentLoadMore);
    }

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [loadMore, hasMore]);

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: 20 }}>
      <h1 style={{ marginBottom: 24 }}>图片画廊 - 无限滚动</h1>

      {/* 图片网格 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: 16,
        }}
      >
        {images.map((image) => (
          <div
            key={image.id}
            style={{
              borderRadius: 8,
              overflow: 'hidden',
              boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
            }}
          >
            <img
              src={image.url}
              alt={image.title}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
                aspectRatio: '4/3',
                objectFit: 'cover',
              }}
            />
            <div style={{ padding: '8px 12px', backgroundColor: '#fff' }}>
              {image.title}
            </div>
          </div>
        ))}

        {/* 骨架屏 - 加载中显示 */}
        {loading &&
          Array.from({ length: 6 }).map((_, i) => (
            <div key={`skeleton-${i}`}>
              <SkeletonCard />
            </div>
          ))}
      </div>

      {/* 触发加载的哨兵元素 */}
      <div
        ref={loadMoreRef}
        style={{
          height: 40,
          margin: '20px 0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {loading && <span>加载中...</span>}
        {!hasMore && images.length > 0 && (
          <span style={{ color: '#999' }}>已加载全部图片</span>
        )}
        {error && <span style={{ color: 'red' }}>{error}</span>}
      </div>

      {/* 全局样式 - 骨架屏动画 */}
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
}

export default ImageGallery;
