# 归档管理 · Session Archive

适用于 DeepSeek Harness `0.2.3-alpha.3` Web 界面的独立插件。参考 [DSH Archive Manager](https://github.com/MichengAI/dsh-archive-manager)，使用 DSH 自带的会话归档状态，不读取、不写入其他插件的收藏，也不替换官方的工作区侧栏。

## 使用

- 从左侧导航或「设置 → 归档管理」进入。入口位置和默认闲置天数可在设置页或插件详情中调整。
- 切换「已归档 / 未归档」，按工作区、更新日期和标题筛选；可打开正文检索。正文检索只读取用户与助手的消息文本，不包含附件、工具输出或推理。
- 勾选会话可批量归档或恢复；也可从侧栏工作区菜单发起归档。整理闲置会话时先预览、再确认；当前面板保留一次撤回入口。不会自动归档，也不会强制停止任务。
- 「预览」无需恢复会话；若想继续对话，选择「恢复并打开」。
- 「存储诊断」可以检查孤儿子代理、缺失的列表缓存和可疑日志头部。日志诊断只读，不会删除疑似损坏的文件；缺失的列表缓存可按提示重建。
- 兼容的宿主可对已归档会话执行「永久删除」，或清理已确认的孤儿子代理。删除前会列出确切目标并要求确认。只删除经宿主确认处于冷状态、没有已知后代、且使用受支持原生 JSONL 格式的会话日志；不级联删除，不会删除项目目录、附件或 spill 文件。此操作不可撤销。

此版本不包含收藏、星标或收藏筛选，也未开放跨工作区移动。

## 安装与测试

- 桌面 DSH：在支持本地包的插件管理器中选择对应的 `.tgz`；也可以通过 CLI，按实际 profile 替换 `web`：`dsh plugin --profile web add /absolute/path/dsh-session-archive-1.0.0.tgz`。
- 鸿蒙 DSHM：打开「设置 → 插件 → 安装插件」，输入 `github.com/lang363/dsh-session-archive`，安装后重启应用。端侧安装器不接受本地 `.tgz`。
- 在源码目录使用 Node.js 22 运行 `node --test test/*.test.mjs test/*.test.cjs`。测试使用模拟客户端和临时会话工件，不操作实际对话。

## 许可

Apache-2.0。归档与设置后端的部分逻辑基于 MichengAI 的 [DSH Archive Manager 1.5.1](https://github.com/MichengAI/dsh-archive-manager)，本项目使用独立 UI 与更窄的后台操作。详见许可证和署名文件。
