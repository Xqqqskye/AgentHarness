<div align="center">

# EvoHarness

**电商选品与竞品调研工作台，由可透视、可自进化的 Python Agent Runtime 驱动。**

[![在线演示](https://img.shields.io/badge/在线体验-EvoHarness_Studio-10b981?style=for-the-badge)](https://xqqqskye.github.io/AgentHarness/)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-38bdf8?style=for-the-badge)](https://www.python.org/)
[![双协议兼容](https://img.shields.io/badge/API-OpenAI_%2F_Anthropic-a78bfa?style=for-the-badge)](#快速启动)

[English](README.md) · [简体中文](README_ZH.md) · [在线交互 Demo（免 API Key）](https://xqqqskye.github.io/AgentHarness/)

</div>

---

## 电商选品演示

1. 点击 **家用咖啡机全链路选品**，比较入门、中端和高端 10 款样品，查看榜单、卖点矩阵、原文证据和待验证机会。
2. 点击 **差评反馈触发 Skill 自进化**，查看低星评论规则的版本差异与对话来源。再运行回放评测，对比原版和候选报告。
3. 点击 **基于 Memory 结论撰写 Listing**，从项目调研中提取痛点，生成标题和五点描述草稿。可将选品报告导出为 Markdown。

| 业务步骤 | EvoHarness 实现 |
| --- | --- |
| 查榜单、读详情、提取差评、保存报告 | `mcp_servers/ecommerce_mcp.py` 的四个 stdio MCP 工具 |
| 执行选品与文案工作流 | `.evo/skills/` 内的 `product-research` 和 `listing-writer` |
| 记住价格带和已完成调研 | 操作系统用户级偏好与 `.evo/research/` 项目报告 |
| 对比三档产品 | 子 Agent 根据提供的商品证据分块分析 |
| 持续改进选品方法 | 会话折叠、反馈溯源、Skill 版本和 Replay × Rules 评测 |

## 查询真实店铺数据

从项目根目录运行 `python -m web_server`，打开 [本地工作台](http://127.0.0.1:8765/)。页面上方的 **查询商品** 无需模型 API Key，支持输入 `家用咖啡机` 或英文关键词，以及可选的价格区间（如 `800-1500`）。默认通过 [WooCommerce Store API](https://developer.woocommerce.com/docs/apis/store-api/) 查询美国 [1st-line Equipment](https://www.1st-line.com/) 的公开店铺目录，价格以 USD 计。结果按店内热度排列，商品页和查询时间随结果返回。月销量、退货率和全平台排名不在该接口范围内。

配置模型 API Key 后，可在 Live 中用对话查询详情、检查公开低星评论和撰写报告。可通过 `EVO_ECOMMERCE_WOO_URL` 指定开放 Store API 的店铺 HTTPS 根网址。`EVO_ECOMMERCE_CATALOG` 也可导入有权使用的 [目录 JSON](web/ecommerce-data.json)，设置时优先于在线店铺。线上静态 Demo 使用合成数据。Live 只加载电商 MCP，计划模式禁止写入报告，项目报告可在新会话召回。

### 淘宝、天猫、京东和拼多多

在项目根目录的本地 `.env` 填写平台凭据后，重启工作台，在 **商品数据源** 下拉框选择对应联盟，也可以在 Live 对话中指定平台。页面显示「待配置」时，表示当前缺少凭据。

| 数据源 | 本地配置 | 销量相关指标 |
| --- | --- | --- |
| [淘宝联盟](https://pub.alimama.com/) | `EVO_TAOBAO_APP_KEY`、`EVO_TAOBAO_APP_SECRET`、`EVO_TAOBAO_ADZONE_ID`（推广位 PID 的最后一段数字） | 商品近 30 天销量，截至昨日 |
| [京东联盟](https://union.jd.com/openplatform) | `EVO_JD_APP_KEY`、`EVO_JD_APP_SECRET`，应用需开通 `jd.union.open.goods.query` | 近 30 天引单量 |
| [拼多多多多进宝](https://jinbao.pinduoduo.com/) | `EVO_PDD_CLIENT_ID`、`EVO_PDD_CLIENT_SECRET`、`EVO_PDD_PID`（完整推广位 ID） | 接口返回的「已拼」等展示文案 |

两个联盟均查询推广商品，支持人民币价格筛选。商品链接、预估到手价或券后价按平台返回值展示。两个联盟商品接口均未提供竞品评论原文。申请权限请参阅 [淘宝联盟接入说明](https://open.alitrip.com/docs/doc.htm?articleId=118970&docType=1&treeId=713) 和 [京东联盟接入说明](https://jos.jd.com/jdunion)。

多多进宝应用需开通商品搜索权限。价格筛选使用最低拼团价，单买价和券面额单独保留。商品详情使用接口返回的 `goods_sign`；响应没有商品直链时，可通过已开通的推广链接接口取得推广链接。多多进宝商品接口未提供竞品评论原文。若推广位要求关联备案参数，可另外填写 `EVO_PDD_CUSTOM_PARAMETERS`。 [多多进宝官方接入说明](https://funimg.pddpic.com/ddjb/2020-12-04/4f8c0c46-e2c3-40e4-bfee-5ac05ba96607.pdf#page=21)

---

## 为什么做 EvoHarness？

市面上的 Agent 项目大多走向两个极端：要么是黑盒聊天套壳，要么是几十万行、难以阅读改造的重型框架。

EvoHarness 的定位是一个**精简、透明、可审计的通用 Agentic Harness**，重点解决 Agent 工程化落地中最核心的两个真问题：
1. **长程任务失忆与错误累积** → 通过**三层结构化自主会话记忆折叠**（`episode_memory` / `working_memory` / `tool_memory`）实现状态重组。
2. **经验不可复用、改 Prompt 怕改坏** → 通过**证据驱动的 Skills 自进化 + 在线 Replay & LLM Judge 评测闭环**，让规则沉淀可溯源、可回放、可对比、可回滚。

---

## 核心亮点

- **零重框架依赖的 Agentic Harness**：纯 Python 统一编排模型推理、工具分发、权限检查、上下文压缩与会话持久化，同时兼容 OpenAI-compatible 与 Anthropic-compatible 双协议。
- **严格的 Runtime 权限边界**：模型只提出动作意图，Runtime 负责执行控制，支持 `Plan Mode` 只读规划、危险 Shell 检查、编辑前先读与文件 `mtime` 冲突保护。
- **三层结构化自主记忆折叠**：支持模型主动调用 `compact_context` 或上下文阈值兜底，将长对话折叠为 `episode_memory`（进展与关键事件）、`working_memory`（当前目标、阻塞与下一步）和 `tool_memory`（工具经验与避坑规则）。
- **可审计的 Skills 自进化闭环**：用 **Pending Window** 捕捉下一轮真实用户反馈作为证据，拆分为 **Extractor（仅抽取）** 与 **Maintainer（相似度检索 + `add / merge / discard` 规则兜底）**，写入 `SKILL.md` 时同步记录版本快照（`history/`）、来源溯源（`provenance`）和使用漏斗（`retrieved / relevant / used`）。
- **在线评测与 Champion 晋升台（`/skill-eval`）**：基于历史真实 Provenance 构造 Replay 样本池，从 `SKILL.md` 编译程序化规则与 `llm_binary` 语义规则，对失败规则生成 **Candidate 候选变体**重跑对比，通过门控后记录 Champion 产物（保守模式不自动覆写线上文件）。
- **EvoHarness Studio 玻璃盒工作台**：零前端框架依赖，支持本地 **Live Runtime 模式** 与免 API Key 的 **Interactive Demo 模式**（支持直接部署到 GitHub Pages）。

---

## 总体架构

```text
用户输入
  -> Prompt 构建 / BM25-lite 检索 Skills / 预取 Memory / 初始化 MCP
  -> 调用 OpenAI-compatible 或 Anthropic-compatible 模型
  -> Runtime 权限检查（Plan Mode / 危险命令拦截 / mtime 校验）
  -> 执行内置工具 / Skill (inline|fork) / MCP / 子 Agent
  -> 自主三层会话记忆折叠（episode / working / tool_memory）
  -> Pending Window 等待下一轮用户反馈
  -> Extractor 抽取候选 -> Maintainer 决策 (add / merge / discard)
  -> 落盘 SKILL.md + 版本快照 + Provenance + Usage Stats
  -> /skill-eval（Replay 样本池 + 规则编译 + LLM Judge + Candidate 试跑 + Champion 门控）
```

---

## 长程任务评测与消融实验（665 题）

在 **GAIA（165 题）** 与 **HLE（500 题）** 上以单条轨迹 `Pass@1` 为唯一主指标评测，并对比关闭自主会话记忆折叠的消融结果：

| 评测集 / 配置 | 通过题数 / 总题数 | Pass@1 | 对比变化 |
| :--- | :---: | :---: | :---: |
| **GAIA（全部 · 开启记忆折叠）** | **88 / 165** | **53.3%** | **较 HiRA 基线 +11.2%** |
| GAIA（消融 · 关闭记忆折叠） | — | 44.7% | **下降 8.6 个百分点** |
| GAIA（HiRA 基线） | — | 42.1% | 基线 |
| **HLE（全部 · 500 题）** | **101 / 500** | **20.2%** | **较 HiRA 基线 +6.6%** |
| HLE（HiRA 基线） | — | 13.6% | 基线 |

---

## 快速启动

### 1. 免配置在线体验
直接打开 **[EvoHarness Studio 在线演示](https://xqqqskye.github.io/AgentHarness/)**，无需 API Key 即可体验：
- **选品执行透视**：咖啡机调研、低星差评反馈、记忆驱动的 Listing 三个合成回放剧本；
- **Skill Evolution & Eval Lab**：查看 `SKILL.md`、版本红绿 Diff、对话 Provenance 溯源、Replay × Rules 矩阵与 Champion 对比；
- **Benchmarks**：GAIA / HLE 665 题成绩与消融柱状图。

### 2. 本地运行

```bash
git clone https://github.com/Xqqqskye/AgentHarness.git
cd AgentHarness
python3 -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

在项目根目录创建 `.env`：

```env
# Anthropic-compatible 示例
APIKEY=sk-your-api-key
API=https://your-host/anthropic
MODEL=claude-sonnet-4-6

# 或 OpenAI-compatible 示例
# OPENAI_API_KEY=sk-your-api-key
# OPENAI_BASE_URL=https://your-host/v1
# MODEL=gpt-4o
```

启动 **EvoHarness Studio（Web 玻璃盒工作台）**：

```bash
python -m web_server --port 8765 --no-browser
# 打开 http://127.0.0.1:8765（未配置 API Key 时自动进入 Demo 模式）
```

或启动 **命令行 REPL**：

```bash
python -m agents.main --accept-edits
# 常用命令：/plan、/compact、/skills、/skill-stats、/skill-eval
```
