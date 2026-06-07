# project-11
修复 `FileUploader.tsx` 组件中拖拽上传区域状态切换的bug：用户拖拽文件到指定区域时，视觉反馈（边框高亮）正常，但松开鼠标后，组件不会自动触发 `onUpload` 回调，需手动点
