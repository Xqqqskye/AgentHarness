<div align="center">

# BearCode · AgentHarness

**9,000 行纯 Python 实现的「玻璃盒」自进化 Agent Runtime：看得见的记忆折叠、可审计的技能进化、可回放的在线评测。**

[![在线演示](https://img.shields.io/badge/在线体验-BearCode_Studio-10b981?style=for-the-badge)](https://xqqqskye.github.io/AgentHarness/)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-38bdf8?style=for-the-badge)](https://www.python.org/)
[![双协议兼容](https://img.shields.io/badge/API-OpenAI_%2F_Anthropic-a78bfa?style=for-the-badge)](#快速启动)

[English](README.md) · [简体中文](README_ZH.md) · [在线交互 Demo（免 API Key）](https://xqqqskye.github.io/AgentHarness/) · [架构文档](wiki/架构设计.md)

</div>

---

## 为什么做 BearCode？

市面上的 Agent 项目大多走向两个极端：要么是黑盒聊天套壳，要么是几十万行、难以阅读改造的重型框架。

BearCode 的定位是一个**精简、透明、可审计的通用 Agentic Harness**，重点解决 Agent 工程化落地中最核心的两个真问题：
1. **长程任务失忆与错误累积** → 通过**三层结构化自主会话记忆折叠**（`episode_memory` / `working_memory` / `tool_memory`）实现状态重组。
2. **经验不可复用、改 Prompt 怕改坏** → 通过**证据驱动的 Skills 自进化 + 在线 Replay & LLM Judge 评测闭环**，让规则沉淀可溯源、可回放、可对比、可回滚。

---

## 核心亮点

- **零重框架依赖的 Agentic Harness**：纯 Python 统一编排模型推理、工具分发、权限检查、上下文压缩与会话持久化，同时兼容 OpenAI-compatible 与 Anthropic-compatible 双协议。
- **严格的 Runtime 权限边界**：模型只提出动作意图，Runtime 负责执行控制，支持 `Plan Mode` 只读规划、危险 Shell 检查、编辑前先读与文件 `mtime` 冲突保护。
- **三层结构化自主记忆折叠**：支持模型主动调用 `compact_context` 或上下文阈值兜底，将长对话折叠为 `episode_memory`（进展与关键事件）、`working_memory`（当前目标、阻塞与下一步）和 `tool_memory`（工具经验与避坑规则）。
- **可审计的 Skills 自进化闭环**：用 **Pending Window** 捕捉下一轮真实用户反馈作为证据，拆分为 **Extractor（仅抽取）** 与 **Maintainer（相似度检索 + `add / merge / discard` 规则兜底）**，写入 `SKILL.md` 时同步记录版本快照（`history/`）、来源溯源（`provenance`）和使用漏斗（`retrieved / relevant / used`）。
- **在线评测与 Champion 晋升台（`/skill-eval`）**：基于历史真实 Provenance 构造 Replay 样本池，从 `SKILL.md` 编译程序化规则与 `llm_binary` 语义规则，对失败规则生成 **Candidate 候选变体**重跑对比，通过门控后记录 Champion 产物（保守模式不自动覆写线上文件）。
- **BearCode Studio 玻璃盒工作台**：零前端框架依赖，支持本地 **Live Runtime 模式** 与免 API Key 的 **Interactive Demo 模式**（支持直接部署到 GitHub Pages）。

---

## 总体架构

![BearCode 总体架构](wiki/assets/architecture/01-overall-architecture.svg)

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

> 完整评测口径与分题型明细见 [wiki/评测部分.md](wiki/评测部分.md)。

---

## 快速启动

### 1. 免配置在线体验
直接打开 **[BearCode Studio 在线演示](https://xqqqskye.github.io/AgentHarness/)**，无需 API Key 即可体验：
- **Runtime X-Ray**：3 个一键演示剧本（长程记忆折叠 / 用户纠偏自进化 / Plan Mode 权限拦截）与右侧三层记忆透视；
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

BEAR_AUTO_SKILL_EVOLUTION=1
BEAR_AUTO_SKILL_TARGET=project
```

启动 **BearCode Studio（Web 玻璃盒工作台）**：

```bash
python -m web_server
# 浏览器自动打开 http://127.0.0.1:8765（未配置 API Key 时自动进入 Demo 模式）
```

或启动 **命令行 REPL**：

```bash
python -m agents.main --accept-edits
# 常用命令：/plan、/compact、/skills、/skill-stats、/skill-eval
```

---

## 更多文档

- [从 0 到 1 学习了解项目](wiki/从0到1学习了解项目.md)
- [架构设计](wiki/架构设计.md)
- [核心源码阅读指南](wiki/核心源码阅读指南.md)
- [Skills 自进化逻辑与实现思路](wiki/Skills自进化逻辑与实现思路.md)
- [在线 Skills 评测实现说明](在线Skills评测实现说明.md)
- [长程任务测评与消融说明](wiki/评测部分.md)
