import React from 'react';
import { ImageGallery } from './ImageGallery';

/**
 * 应用入口 —— 演示 ImageGallery 无限滚动懒加载组件
 */
export function App() {
  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f5f5f5' }}>
      <ImageGallery />
    </div>
  );
}

export default App;
