# 非遗百科数据库

V1.1 使用 Electron 自带 Node.js 的 `node:sqlite`。仓库此前没有可沿用的 SQLite 文件、表定义或迁移脚本。应用首次读取百科时，在 Electron 的 `userData` 目录创建 `heritage.sqlite`。只有主进程读写数据库，学习记录留在本机。

- macOS 默认位置为 `~/Library/Application Support/amazing-pet/`。
- Windows 默认位置为 `%APPDATA%/amazing-pet/`。
- 完全退出应用后，可复制 `heritage.sqlite` 备份，或删除它以清除进度。下次打开百科会重新导入首批资料。

| 表 | 内容 |
| --- | --- |
| `heritage` | 项目 ID、顺序、名称、分类、地区、正文、图片说明、资料链接、审核状态和学科关联。正文及关联字段存为 JSON |
| `questions` | 项目 ID、题目 ID、顺序、题干、选项、正确选项和解析 |
| `attempts` | 每次有效提交的项目、UTC 时间、得分和总题数 |
| `answers` | 每次提交的逐题选择和对错 |
| `completions` | 每项非遗首次全对的 UTC 时间 |

首次运行由 `PRAGMA user_version = 0` 迁移到版本 1。建表、导入种子和更新版本在同一个事务中执行。打开版本 1 不会重置记录，比应用更新的版本会拒绝写入。一次答题的总分、逐题结果和首次完成状态也是同一笔事务。重复提交全对可增加历史记录，完成进度只计一次。

种子位于 `knowledge/catalog.json`，原创教学示意图位于 `knowledge/illustrations/<项目 ID>.svg`。 `source-checked` 表示已核对文字依据，`pending` 表示待审核。后续更新内容应新增迁移、保留历史记录，并沿用稳定的项目 ID。修改既有题目的选项含义时应采用新的题目 ID。

数据接口 `list`、`detail`、`submit` 分别提供列表、详情和评分。后续 AI 问答可读详情的来源和审核状态，徽章可用 `firstCompletion` 和完成时间，学科扩展可用 `subjects`。这些扩展本版尚未开发。
