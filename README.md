<div align="center">

# BearCode · AgentHarness

**An open-source, glass-box self-evolving Agent Runtime — in ~9,000 lines of pure Python.**

[![Interactive Demo](https://img.shields.io/badge/Live_Demo-BearCode_Studio-10b981?style=for-the-badge)](https://xqqqskye.github.io/AgentHarness/)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-38bdf8?style=for-the-badge)](https://www.python.org/)
[![Dual Protocol](https://img.shields.io/badge/API-OpenAI_%2F_Anthropic-a78bfa?style=for-the-badge)](#quick-start)

[English](README.md) · [简体中文](README_ZH.md) · [Interactive Studio Demo (No API Key)](https://xqqqskye.github.io/AgentHarness/) · [Architecture Docs](wiki/架构设计.md)

</div>

---

## Why BearCode?

Most agent frameworks are either **black-box wrappers** or **hundreds of thousands of lines of heavy abstractions**. BearCode takes the opposite approach: a transparent, hackable **Agentic Harness** inspired by Claude Code's runtime principles, focused on two hard engineering problems in production agents:

1. **Long-Horizon Context Decay** → Solved via **Autonomous 3-Layer Session Memory Folding** (`episode_memory`, `working_memory`, `tool_memory`).
2. **Unrepeatable & Unauditable Experience** → Solved via **Evidence-Backed Skills Self-Evolution** + **Online Replay & LLM-Judge Evaluation** (`Extractor → Maintainer → Snapshot/Provenance → Replay Eval → Champion Gate`).

Zero heavy agent frameworks. Just clean Python, dual OpenAI/Anthropic protocol support, strict runtime permission boundaries, MCP client, sub-agents, and **BearCode Studio** to X-ray every step.

---

## Key Highlights

- **Glass-Box Agentic Harness (`agents/agent.py`, `agents/tools.py`)**: Models only propose intent; the Runtime enforces permission checks (`plan` / `acceptEdits` / `dontAsk`), dangerous shell guards, read-before-edit & `mtime` conflict checks, tool dispatch, and session persistence.
- **Autonomous Session Memory Folding (`agents/session_memory.py`)**: Compresses long histories into structured `episode_memory` (progress & key events), `working_memory` (immediate goal, blockers, next actions), and `tool_memory` (tool patterns & pitfalls) — triggered autonomously via `compact_context` or by context watermark.
- **Auditable Skills Self-Evolution (`agents/online_skill_evolution.py`, `agents/skill_evolution.py`)**: Uses a **Pending Window** to capture *next-turn user feedback* as evidence, splits extraction (**Extractor**) from deduplication (**Maintainer**: `add / merge / discard`), writes versioned `SKILL.md` with pre-evolution snapshots and full provenance, and tracks real `retrieved / relevant / used` funnels.
- **Online Replay & LLM-Judge Evaluation (`/skill-eval`, `agents/online_skill_eval.py`)**: Freezes real provenance dialogues into replay pools, compiles `programmatic` + `llm_binary` rules from `SKILL.md`, generates failure-driven **Candidate Variants** for A/B replay, and gates **Champion** promotion without silently overwriting active skills.
- **Dual Protocol + MCP + Sub-Agents**: Native OpenAI-compatible and Anthropic-compatible loops sharing one tool/memory/skill runtime, plus a custom stdio JSON-RPC MCP client (`agents/mcp_client.py`) and isolated `explore` / `plan` / `general` sub-agents.
- **BearCode Studio (`web_server.py`, `web/`)**: Dependency-free Web X-Ray UI with **Live Runtime Mode** and **Zero-Key Interactive Demo Mode** (deployable directly on GitHub Pages).

---

## Architecture

![BearCode Overall Architecture](wiki/assets/architecture/01-overall-architecture.svg)

```text
User Input
  └─► Prompt Assembly + BM25-lite Skill Retrieval + Memory Prefetch
        └─► OpenAI / Anthropic Compatible Model Loop
              └─► Runtime Permission Guard (Plan Mode / Shell Guard / mtime Check)
                    └─► Execute Built-in Tool / Skill (inline|fork) / MCP / Sub-Agent
                          └─► Autonomous Memory Folding (episode / working / tool)
                                └─► Pending Window + Next-Turn User Feedback
                                      └─► Extractor ─► Maintainer (add|merge|discard)
                                            └─► SKILL.md + Snapshot + Provenance
                                                  └─► /skill-eval (Replay + LLM Judge + Champion)
```

---

## Benchmarks & Ablation (665 Long-Horizon Tasks)

Evaluated using single-trajectory `Pass@1` on **GAIA (165 tasks)** and **HLE (500 tasks)** against HiRA baseline, plus a controlled ablation disabling autonomous session memory folding:

| Benchmark / Setting | Passed / Total | Pass@1 | Delta |
| :--- | :---: | :---: | :---: |
| **GAIA (All · BearCode + Memory Folding)** | **88 / 165** | **53.3%** | **+11.2% vs HiRA** |
| GAIA (Ablation · Memory Folding OFF) | — | 44.7% | **-8.6% drop** |
| GAIA (HiRA Baseline) | — | 42.1% | baseline |
| **HLE (All · 500 tasks)** | **101 / 500** | **20.2%** | **+6.6% vs HiRA** |
| HLE (HiRA Baseline) | — | 13.6% | baseline |

> Full methodology and per-category breakdown (Text / File / Multimodal): [wiki/评测部分.md](wiki/评测部分.md)

---

## Quick Start

### 1. Try Online (No API Key Required)
Open **[BearCode Studio Live Demo](https://xqqqskye.github.io/AgentHarness/)** to explore:
- **Runtime X-Ray**: One-click interactive scenarios for Memory Folding, Self-Evolution, and Plan Mode Guards.
- **Skill Evolution & Eval Lab**: Inspect `SKILL.md`, version diffs, conversation provenance, Replay × Rules matrix, and Champion promotion.
- **Benchmarks**: GAIA / HLE results and memory-folding ablation charts.

### 2. Run Locally

```bash
git clone https://github.com/Xqqqskye/AgentHarness.git
cd AgentHarness
python3 -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

Configure `.env` (supports either Anthropic-compatible or OpenAI-compatible endpoints):

```env
# Anthropic-compatible
APIKEY=sk-your-api-key
API=https://your-host/anthropic
MODEL=claude-sonnet-4-6

# Or OpenAI-compatible
# OPENAI_API_KEY=sk-your-api-key
# OPENAI_BASE_URL=https://your-host/v1
# MODEL=gpt-4o

BEAR_AUTO_SKILL_EVOLUTION=1
BEAR_AUTO_SKILL_TARGET=project
```

Launch **BearCode Studio** (Glass-Box Web UI):

```bash
python -m web_server
# Opens http://127.0.0.1:8765 (automatically falls back to Demo Mode if no API key is set)
```

Or launch the **CLI REPL**:

```bash
python -m agents.main --accept-edits
# Useful commands inside REPL: /plan, /compact, /skills, /skill-stats, /skill-eval
```

---

## Repository Structure

```text
AgentHarness/
├── agents/
│   ├── agent.py                   # Core Agent Loop, dual-protocol client, folding & context management
│   ├── tools.py                   # Built-in tools & runtime permission boundaries
│   ├── session_memory.py          # 3-layer structured session memory folding schema
│   ├── skills.py                  # Skill discovery, BM25-lite retrieval, inline/fork execution
│   ├── online_skill_evolution.py  # Pending window Extractor & Maintainer (add/merge/discard)
│   ├── skill_evolution.py         # Versioned SKILL.md writer, history snapshots, provenance & usage stats
│   ├── online_skill_eval.py       # Replay pool, rule compiler, LLM judge, candidate trials & champion gate
│   ├── memory.py                  # Project-isolated long-term factual memory
│   ├── mcp_client.py              # Zero-dependency stdio JSON-RPC MCP client
│   └── subagent.py                # Isolated sub-agents (explore / plan / general)
├── web_server.py                  # BearCode Studio HTTP/API server
├── web/                           # BearCode Studio frontend (Live + GitHub Pages Demo Mode)
├── research/                      # Vertical example: Bear Research ADR Workbench
├── wiki/                          # Architecture diagrams, deep-dive docs & evaluation methodology
└── .github/workflows/             # Automated GitHub Pages deployment for BearCode Studio
```

## Documentation

- [中文完整说明 (README_ZH.md)](README_ZH.md)
- [Architecture Design](wiki/架构设计.md)
- [Skills Self-Evolution Deep Dive](wiki/Skills自进化逻辑与实现思路.md)
- [Online Skills Evaluation Spec](在线Skills评测实现说明.md)
- [GAIA / HLE Evaluation & Ablation](wiki/评测部分.md)
