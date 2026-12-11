# EvoHarness Research · 技术选型与决策工作台

**让每一次技术选型都有据可查。** 将研究问题、候选方案、资料原文和待验证事项整理为可评审的架构决策记录（ADR）。以「SQLite 还是 PostgreSQL」示例项目体验整条流程。

1. **研究计划**：填写问题、项目约束、候选方案与评审维度。
2. **来源与证据**：粘贴来源原文，保存带出处的事实。点击证据的来源可展开对应原文。录入证据时会核对引文是否在原文中。
3. **决策记录**：按评价维度记录各方案取舍，确认选择、记录待验证事项，导出 Markdown。评审反馈可以手动保存为团队检查项，自动加入后续新建项目。

## 本地运行

### 浏览器演示

在仓库根目录运行 `python -m http.server 8770 --directory research`，打开 [本地工作台](http://127.0.0.1:8770/)。无需安装依赖或配置 API Key。

### 连接 EvoHarness 模型运行时

在仓库根目录创建虚拟环境，安装 `requirements.txt`，并按 [EvoHarness 的配置说明](../README.md#2-配置-env) 设置本地模型接口。然后用虚拟环境的 Python 运行：

```shell
python -m research_server
```

打开 [本地工作台](http://127.0.0.1:8770/)。添加资料后点「AI 分析资料」，本地服务会通过 EvoHarness 的 `Agent.run_once()` 发送选型问题、规则和来源原文给已配置的模型服务。它核对每条返回引文是否出现在原文中，供用户检查结论是否成立。模型不会自行联网查资料。

## GitHub Pages

仓库的 `Settings → Pages → Source` 选择 `GitHub Actions`，工作流会从 `main` 发布 `research/` 下的静态页面。也可在 Actions 中手动运行 `EvoHarness Research Pages`。

静态演示支持手动研究、证据关联、规则复用与导出。AI 分析依赖本地 Python 服务。项目、来源和规则保存在当前浏览器的本地存储中，跨浏览器或设备使用时需要另外导出记录。

## 和原始 Harness 的关系

EvoHarness 负责模型协议与执行循环。第一版以只处理用户提供资料的方式调用它。当前评审规则由用户输入并启用，保存在浏览器中。它体现了「评审方法复用」，与命令行 Harness 从对话反馈抽取并更新 `SKILL.md` 的功能各自独立。
