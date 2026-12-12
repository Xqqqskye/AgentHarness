<div align="center">

# EvoHarness

**Ecommerce product research and competitive analysis, powered by a transparent and self-evolving Python agent runtime.**

[![Interactive Demo](https://img.shields.io/badge/Live_Demo-EvoHarness_Studio-10b981?style=for-the-badge)](https://xqqqskye.github.io/AgentHarness/)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-38bdf8?style=for-the-badge)](https://www.python.org/)
[![Dual Protocol](https://img.shields.io/badge/API-OpenAI_%2F_Anthropic-a78bfa?style=for-the-badge)](#quick-start)

[English](README.md) · [简体中文](README_ZH.md) · [Interactive Studio Demo (No API Key)](https://xqqqskye.github.io/AgentHarness/)

</div>

---

## Ecommerce Research Walkthrough

1. Run **Home espresso machine research** to compare ten sample products across three price tiers. The report includes a ranking, a feature matrix, evidence from low-star reviews and an opportunity to validate.
2. Submit **Prioritize 1–2 star reviews**. Examine the Skill diff and feedback provenance, then run the replay evaluation to compare the original and revised report on the same rules.
3. Run **Write a Listing from Memory** to produce a title and five bullets, using the saved research and marking unverified specifications. Export the report as Markdown.

| Stage | EvoHarness component |
| --- | --- |
| Ranked catalog, specifications, low-star quotes, Markdown storage | Four stdio tools in `mcp_servers/ecommerce_mcp.py` |
| Research and Listing workflow | `product-research` and `listing-writer` in `.evo/skills/` |
| Recall preferences and completed research | Local user preference file and project reports in `.evo/research/` |
| Compare price tiers | Isolated analysis sub-agents working from supplied evidence |
| Preserve progress and improve methods | Session folding, versioned Skill feedback, Replay × Rules and Champion evaluation |

## Live store catalog

Run `python -m web_server` from the repository root and open the [local Studio](http://127.0.0.1:8765/). The product search form accepts a keyword such as `espresso machine` and an optional price range such as `800-1500`, without a model API key. It reads the public catalog of [1st-line Equipment](https://www.1st-line.com/) via the [WooCommerce Store API](https://developer.woocommerce.com/docs/apis/store-api/). Prices are in USD and results are ordered by store popularity. The API supplies product URLs and public reviews, while marketplace rankings, monthly sales, and return rates are unavailable.

With a model API key, Live chat can retrieve product details, inspect public low-star reviews, and prepare reports. Set `EVO_ECOMMERCE_WOO_URL` to the HTTPS base URL of another store with a public Store API. `EVO_ECOMMERCE_CATALOG` takes precedence when set to an authorized [catalog JSON file](web/ecommerce-data.json). The hosted static Demo uses synthetic data. Live loads only the ecommerce MCP server, and plan mode disables report writes. Project reports persist across sessions.

For Taobao/Tmall or JD, add the corresponding affiliate application credentials from [`.env.example`](.env.example) to your local `.env` and restart the Studio. Select the platform in the catalog form or specify it in Live chat. Prices are in CNY. Taobao reports 30-day sales through the previous day, and JD reports 30-day attributed orders. The affiliate APIs cover their promotional catalogs and do not supply competitor review text. See the [Taobao Union API](https://developer.alibaba.com/docs/api.htm?apiId=64759) and [JD Union API](https://jos.jd.com/jdunion).

To use Pinduoduo, configure `EVO_PDD_CLIENT_ID`, `EVO_PDD_CLIENT_SECRET`, and `EVO_PDD_PID` with a Duo Duo Jinbao developer application and its promotion placement. Price filtering uses the minimum group price in CNY. Coupon face values and platform sales labels remain separate fields. See the [Duo Duo Jinbao integration guide](https://funimg.pddpic.com/ddjb/2020-12-04/4f8c0c46-e2c3-40e4-bfee-5ac05ba96607.pdf#page=21).

---

## Why EvoHarness?

Most agent frameworks are either **black-box wrappers** or **hundreds of thousands of lines of heavy abstractions**. EvoHarness takes the opposite approach: a transparent, hackable **Agentic Harness** focused on two hard engineering problems in production agents:

1. **Long-Horizon Context Decay** → Solved via **Autonomous 3-Layer Session Memory Folding** (`episode_memory`, `working_memory`, `tool_memory`).
2. **Unrepeatable & Unauditable Experience** → Solved via **Evidence-Backed Skills Self-Evolution** + **Online Replay & LLM-Judge Evaluation** (`Extractor → Maintainer → Snapshot/Provenance → Replay Eval → Champion Gate`).

Zero heavy agent frameworks. Just clean Python, dual OpenAI/Anthropic protocol support, strict runtime permission boundaries, a custom stdio JSON-RPC MCP client, isolated sub-agents, and **EvoHarness Studio** to X-ray every step.

---

## Key Highlights

- **Glass-Box Agentic Harness (`agents/agent.py`, `agents/tools.py`)**: Models only propose intent; the Runtime enforces permission checks (`plan` / `acceptEdits` / `dontAsk`), dangerous shell guards, read-before-edit & `mtime` conflict checks, tool dispatch, and session persistence.
- **Autonomous Session Memory Folding (`agents/session_memory.py`)**: Compresses long histories into structured `episode_memory` (progress & key events), `working_memory` (immediate goal, blockers, next actions), and `tool_memory` (tool patterns & pitfalls) — triggered autonomously via `compact_context` or by context watermark.
- **Auditable Skills Self-Evolution (`agents/online_skill_evolution.py`, `agents/skill_evolution.py`)**: Uses a **Pending Window** to capture *next-turn user feedback* as evidence, splits extraction (**Extractor**) from deduplication (**Maintainer**: `add / merge / discard`), writes versioned `SKILL.md` with pre-evolution snapshots and full provenance, and tracks real `retrieved / relevant / used` funnels.
- **Online Replay & LLM-Judge Evaluation (`/skill-eval`, `agents/online_skill_eval.py`)**: Freezes real provenance dialogues into replay pools, compiles `programmatic` + `llm_binary` rules from `SKILL.md`, generates failure-driven **Candidate Variants** for A/B replay, and gates **Champion** promotion without silently overwriting active skills.
- **Dual Protocol + MCP + Sub-Agents**: Native OpenAI-compatible and Anthropic-compatible loops sharing one tool/memory/skill runtime, plus a custom stdio JSON-RPC MCP client (`agents/mcp_client.py`) and isolated `explore` / `plan` / `general` sub-agents.
- **EvoHarness Studio (`web_server.py`, `web/`)**: Dependency-free Web X-Ray UI with **Live Runtime Mode** and **Zero-Key Interactive Demo Mode** (deployable directly on GitHub Pages).

---

## Architecture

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
| **GAIA (All · EvoHarness + Memory Folding)** | **88 / 165** | **53.3%** | **+11.2% vs HiRA** |
| GAIA (Ablation · Memory Folding OFF) | — | 44.7% | **-8.6% drop** |
| GAIA (HiRA Baseline) | — | 42.1% | baseline |
| **HLE (All · 500 tasks)** | **101 / 500** | **20.2%** | **+6.6% vs HiRA** |
| HLE (HiRA Baseline) | — | 13.6% | baseline |

---

## Quick Start

### 1. Try Online (No API Key Required)
Open **[EvoHarness Studio Live Demo](https://xqqqskye.github.io/AgentHarness/)** to explore:
- **Runtime X-Ray**: Espresso machine research, low-star review feedback, and a Listing based on saved research. The Pages demo uses synthetic replay.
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
```

Launch **EvoHarness Studio** (Glass-Box Web UI):

```bash
python -m web_server --port 8765 --no-browser
# Open http://127.0.0.1:8765 (automatically falls back to Demo Mode if no API key is set)
```

Or launch the **CLI REPL**:

```bash
python -m agents.main --accept-edits
# Useful commands inside REPL: /plan, /compact, /skills, /skill-stats, /skill-eval
```

---

## Repository Structure

```text
EvoHarness/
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
├── web_server.py                  # EvoHarness Studio HTTP/API server
├── web/                           # EvoHarness Studio frontend (Live + GitHub Pages Demo Mode)
└── .github/workflows/             # Automated GitHub Pages deployment for EvoHarness Studio
```
