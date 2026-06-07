# ccrl31479601 - qwen (qwen3.7-max)

修复 `FileUploader.tsx` 组件中拖拽上传区域状态切换的bug：用户拖拽文件到指定区域时，视觉反馈（边框高亮）正常，但松开鼠标后，组件不会自动触发 `onUpload` 回调，需手动点击“上传”按钮才能提交。同时，上传成功后进度条没有重置，依旧显示100%，导致用户误以为文件还在上传中。请确保拖拽操作能正确触发上传流程，并在上传完成后重置界面状态。

## Requirements
- Language: TypeScript
- Type: 外部前端bug修复
- Model: qwen
- Please implement a complete solution in the src/ directory
- Make sure the code is runnable