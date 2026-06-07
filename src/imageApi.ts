/**
 * 模拟分页图片 API
 * 返回分页的图片数据，模拟网络延迟
 */

export interface ImageItem {
  id: string;
  url: string;
  title: string;
  width: number;
  height: number;
}

export interface FetchImagesResult {
  images: ImageItem[];
  hasMore: boolean;
  totalCount: number;
}

const TOTAL_IMAGES = 48;
const PAGE_SIZE = 12;

// 使用 picsum.photos 生成随机图片
function generateImage(index: number): ImageItem {
  const seed = index + 1;
  return {
    id: `img-${seed}`,
    url: `https://picsum.photos/seed/${seed}/400/300`,
    title: `图片 #${seed}`,
    width: 400,
    height: 300,
  };
}

// 生成所有图片数据
const allImages: ImageItem[] = Array.from({ length: TOTAL_IMAGES }, (_, i) =>
  generateImage(i)
);

/**
 * 模拟分页获取图片
 * @param page 页码（从 1 开始）
 * @param pageSize 每页数量
 */
export async function fetchImages(
  page: number,
  pageSize: number = PAGE_SIZE
): Promise<FetchImagesResult> {
  // 模拟网络延迟 600-1200ms
  await new Promise((resolve) =>
    setTimeout(resolve, 600 + Math.random() * 600)
  );

  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const images = allImages.slice(start, end);

  return {
    images,
    hasMore: end < TOTAL_IMAGES,
    totalCount: TOTAL_IMAGES,
  };
}
