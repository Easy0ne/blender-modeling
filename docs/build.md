# 双端模型生成与验证

## 日常使用

保留交付文件原件，另存副本试摆。Blender 和网页使用同一份初始场景，各自独立运行。用布局文件传递改动，打开另一端并不会自动更新。

**网页**　解压后用支持 WebGL 2 的浏览器打开 home.html。切到「俯视」拖家具，滚轮放大。点列表里的物品可以输入位置和角度。「量距」需要点两个表面，测得的是点击点的距离，通行宽度需要自己选对端点。用「方案」导出当前布局，另存为 JSON。浏览器本地保存可能因清理缓存或更换文件路径而丢失。

**网页 v0.2**　选中家具查看按俯视方向的可移动距离。用「沙发床」检查预留区。点击「试移」才会改变家具坐标，撤销可恢复。斜线预览只在网页显示。详细的检查范围见[网页说明](../web/README.md)。与 v0.1 共用原始场景时，旧布局可直接导入。更换本地 HTML 路径前，先在旧版导出需要保留的方案。

**Blender**　用 Blender 4.3 或更高版本打开 living.blend。默认俯视，顶面在视口中隐藏，渲染时显示。单击家具按 G 移动，用 X 或 Y 限定轴向，俯视按 R 旋转。每组家具由一个网格的多个独立部分组成，按 Tab 进入编辑模式、悬停并按 L 可选择相连部分。其他软件版本请先试用副本。

**可选中文面板**　在 Blender 的「编辑 → 偏好设置 → 插件」菜单中选择「从磁盘安装」，选择 home_panel.py 并启用「我的家 · 布局工具」。切换到物体模式，在 3D 视图按 N，打开「我的家」。可以输入位置、旋转、单独归位、恢复全屋初始摆放和切换观察点。墙面和顶面按钮只改变视口可见性。使用导入前先另存当前摆放。

**交换布局**　从网页的「方案」导出，在 Blender 面板点击「导入布局」。反向使用 Blender 的「导出布局」和网页的「方案 → 导入」。只交换家具编号、毫米坐标和绕 Z 轴的角度，不带网格、材质、相机、灯光和临时显隐。保持家具编号和层级不变。几何更新后场景指纹会变化，请先在副本中核对兼容性。Blender 插件拒绝来源不符的文件。布局 JSON 与完整场景 scene.json 用途不同。

## 开发流程

本仓库的通用生成器不含真实住宅数据。先在已授权的工作区恢复私人资料，勿将其提交到 Git。使用 Python 3、Blender 4.3.2、Node.js 18 或更高版本。以下从仓库根目录执行。

1. 每次修改前把上一版私人场景目录复制成新版本。保留用户的 Blender 文件与已导出的布局。以下示例生成独立的候选版。
2. 在副本中更新 inputs.json 的参数或 compose.py 的摆位与形状，保留测量来源。不要手改网页中嵌入的数值。
3. 运行双端构建和检查。旧版房间如不含某些候选视图，可按该版数据调整命令。

```sh
test ! -e private/next && cp -R private/v01 private/next
# 修改副本中的参数后
python3 private/next/compose.py
npm --prefix web ci
npm --prefix web test
node web/build.js private/next/scene.json private/next/candidate.html
blender -b --factory-startup --python-exit-code 1 -P blender/build.py -- private/next/scene.json private/next/candidate.blend --scan private/scan01/scan-reference.blend
blender -b private/next/candidate.blend --python-exit-code 1 -P blender/verify.py -- private/next/scene.json private/next/candidate.html
python3 web/smoke.py private/next/candidate.html
```

验证器还可在 HTML 参数后接一个从该网页导出的布局文件和一个新的输出路径，以测试导入、导出和错误数据处理。浏览器测试需安装 Playwright 和 Chromium。生成器默认拒绝覆盖 .blend 文件。网页构建会覆盖指定 HTML。用户手工精修的网格需单独保留，重建时不会自动合并。

## 坐标与单位

- scene.json 使用毫米，右手系，Z 向上。组的 pos 是世界坐标，yaw 为度数。零件 pos 是组内中心，size 是沿局部轴的全尺寸，rot 按 X、Y、Z 顺序以度旋转。
- Blender 把毫米换算成米保存，显示毫米。Three.js 在父级变换到 Y 向上，载入和导出时仍使用原坐标。视口材质和光照可以不同。
- layout JSON 格式为 version 1、units mm、scene 为源文件 SHA-256 前 16 位，groups 仅包含全部可移动组的 id、pos、yaw。该指纹用于版本匹配。
