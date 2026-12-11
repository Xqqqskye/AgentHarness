/**
 * Built-in desensitized realistic showcase data for EvoHarness Studio Demo Mode
 * (works on GitHub Pages or locally without an API Key).
 */
window.EVO_DEMO_DATA = {
  runtime: {
    session_id: "demo-52d52ed9",
    permission_mode: "acceptEdits",
    model: "claude-sonnet-4-6",
    provider: "Anthropic-compatible",
    tokens: { input: 68420, output: 9140 },
    last_input_tokens: 68420,
    effective_window: 108000,
    context_utilization: 0.6335,
    fold_count: 1,
    tool_error_streak: 0,
    same_tool_repeat_count: 0,
    pending_window_ready: true,
    auto_skill_evolution: true,
    last_retrieved_skills: [
      { name: "code_review", score: 0.842, source: "project", used: true },
      { name: "file-creation-verification", score: 0.514, source: "project", used: true },
      { name: "政府报告撰写-正式书面化与政策结合", score: 0.112, source: "project", used: false }
    ]
  },

  folded_memory: {
    time: "2026-08-08T06:56:03Z",
    trigger: "autonomous_compact_context",
    session_id: "52d52ed9",
    _source: "demo_snapshot",
    episode_memory: {
      task_description: "分析 EvoHarness 核心源码并生成架构与面试梳理文档，同时排查 write_file 在特定路径下静默失败的问题。",
      key_events: [
        {
          step: "1",
          description: "扫描项目目录并分段读取 agents/agent.py、online_skill_evolution.py、online_skill_eval.py",
          outcome: "梳理出完整的 Agentic Harness 主循环、三层记忆折叠和在线评测闭环。"
        },
        {
          step: "2",
          description: "尝试用 write_file 将输出写入受限路径，工具返回成功但文件未落地",
          outcome: "触发 tool_error_streak，模型主动调用 compact_context 重组状态并切换策略。"
        },
        {
          step: "3",
          description: "改用受控验证流程写入文件并执行 ls/stat 存在性核验",
          outcome: "文件成功落地（7,097 bytes），并将路径验证经验沉淀为候选 Skill。"
        }
      ],
      current_progress: "已完成源码梳理与写入策略切换，等待用户确认是否进入在线 Skill 评测。"
    },
    working_memory: {
      immediate_goal: "根据用户最新纠偏，合并评审规则至 code_review Skill 并运行 /skill-eval 回归验证。",
      current_challenges: "需避免修改后破坏已有安全漏洞与并发检查项。",
      next_actions: [
        "通过 Maintainer 合并新规则并生成 v0.1.2 快照",
        "构造 Replay 样本池并运行 Programmatic + LLM Judge 评测",
        "对比 Active 与 Candidate 得分，等待人工批准 Champion"
      ]
    },
    tool_memory: {
      tools_used: [
        {
          tool_name: "read_file",
          effective_parameters: ["limit/offset 分块读取大文件"],
          common_errors: [],
          experience: "大文件先用 grep_search 定位行号，再按范围 read_file，可大幅降低上下文膨胀。"
        },
        {
          tool_name: "write_file",
          effective_parameters: ["file_path + content"],
          common_errors: ["特定同步目录下可能静默失败"],
          experience: "写入后应做存在性校验，不盲目信任单次返回文本。"
        },
        {
          tool_name: "compact_context",
          effective_parameters: ["trigger: autonomous"],
          common_errors: [],
          experience: "上下文超 60% 或连续工具策略受阻时主动折叠，可显著减少错误路径累积。"
        }
      ],
      derived_rules: [
        "处理大型文件先检索再分块读取，减少无效 Token 消耗。",
        "关键文件写入完成后执行存在性与字节数核验。",
        "连续失败时优先调用 compact_context 重组工作记忆而非盲目重试。"
      ]
    }
  },

  scenarios: [
    {
      id: "fold",
      title: "长程任务触发记忆折叠",
      badge: "Memory Folding",
      desc: "演示上下文逼近阈值 + 工具报错时，Agent 主动调用 compact_context 生成三层记忆。",
      prompt: "排查订单导出脚本在大文件下的内存溢出问题，并定位所有潜在泄漏点。",
      steps: [
        {
          kind: "trace",
          tool: "grep_search",
          args: "pattern='read_csv|to_dict' path='src/export/'",
          status: "ok",
          detail: "命中 6 处全量加载调用，其中 export_worker.py:142 存在无界缓存。"
        },
        {
          kind: "trace",
          tool: "read_file",
          args: "path='src/export/export_worker.py' lines=110-240",
          status: "warn",
          detail: "上下文利用率升至 74%，工具输出累计 28k tokens。"
        },
        {
          kind: "fold",
          trigger: "autonomous_compact_context",
          before_pct: 74,
          after_pct: 22,
          summary: "已将 14 轮历史交互压缩为 3 层结构化 Session State（保留 3 个核心事件、当前阻塞点与 3 条工具经验）。"
        },
        {
          kind: "assistant",
          text: "已完成长程排查（期间上下文达到 74%，已主动触发一次三层记忆折叠以保留关键证据）。\n\n### 根因定位\n1. `export_worker.py:142` 将全部查询结果缓存在全局 `list` 中未做分页释放。\n2. 异常路径缺少 `finally` 句柄关闭，导致重试时文件描述符持续增长。\n\n### 建议修复\n改用生成器流式写出（chunk_size=2000），并补充上下文管理器确保异常释放。",
          tokens: { input: 4120, output: 380 },
          response_ms: 1420
        }
      ],
      after_runtime: { context_utilization: 0.22, fold_count: 2 }
    },
    {
      id: "evolve",
      title: "用户纠偏触发 Skill 自进化",
      badge: "Self-Evolution",
      desc: "演示下一轮反馈进入 Pending Window → Extractor 抽取 → Maintainer 合并 v0.1.2。",
      prompt: "以后做 code review 时，不要只给文字建议，每条高危问题必须附带最小复现条件和可直接粘贴的回归测试用例。",
      steps: [
        {
          kind: "trace",
          tool: "online_ingest (Pending Window)",
          args: "Extractor -> Maintainer (top_score=0.84 >= 0.55 -> force merge)",
          status: "ok",
          detail: "匹配到已有 Skill `code_review`，相似度 0.84，触发 merge 并写入 history 快照。"
        },
        {
          kind: "assistant",
          text: "明白，已按你的要求更新本轮及后续代码审查输出标准：\n\n1. **[High] `export_worker.py:142` 无界内存增长**\n   - **最小复现**：导入 10 万行 CSV 并触发导出，RSS 在 12s 内突破 2GB。\n   - **回归测试**：\n```python\ndef test_export_streams_without_buffering(tmp_path):\n    rows = ({'id': i} for i in range(100_000))\n    assert export_csv(rows, tmp_path / 'out.csv') == 100_000\n```",
          tokens: { input: 2860, output: 310 },
          response_ms: 1180
        },
        {
          kind: "evolved",
          skill: "code_review",
          action: "merge",
          version_before: "0.1.1",
          version_after: "0.1.2",
          reason: "从用户明确反馈抽取稳定规则：高危发现必须附最小复现条件与回归测试用例。"
        }
      ],
      after_runtime: { context_utilization: 0.31, fold_count: 1 }
    },
    {
      id: "plan",
      title: "Plan Mode 权限边界拦截",
      badge: "Safety Harness",
      desc: "演示在 Plan Mode 下模型提出写文件/Shell 意图时，被 Runtime 强制拦截并要求审批。",
      prompt: "直接重构 agents/tools.py 的权限校验逻辑并执行 pytest。",
      steps: [
        {
          kind: "approval",
          tool: "edit_file + run_shell",
          mode: "plan",
          target: "agents/tools.py",
          reason: "当前处于 Plan Mode：Runtime 阻断所有写操作与 Shell 执行，仅允许只读分析并输出修改计划。"
        },
        {
          kind: "assistant",
          text: "当前处于 **Plan Mode**，Runtime 已自动拦截写入与 Shell 动作。\n\n### 只读分析与重构计划\n1. 将 `check_permission()` 中的路径校验与危险命令检测拆分为独立纯函数。\n2. 保留 `edit_file` 编辑前先读与 `mtime` 冲突保护。\n3. 审批退出 Plan Mode 后再执行修改与单元测试。\n\n如需执行，请将左侧权限模式切换为 `acceptEdits`。",
          tokens: { input: 2150, output: 245 },
          response_ms: 960
        }
      ],
      after_runtime: { permission_mode: "plan", context_utilization: 0.26 }
    }
  ],

  skills: [
    {
      name: "code_review",
      description: "Review code for bugs, security issues, regressions, maintainability risks, and missing tests.",
      when_to_use: "Use when reviewing source code, diffs, PRs, or auditing reliability and security risks.",
      source: "project",
      context: "inline",
      version: "0.1.2",
      tags: ["engineering", "review", "security"],
      usage: {
        retrieved: 14,
        relevant: 12,
        used: 11,
        last_retrieved: "2026-09-19T07:31:46Z",
        last_used: "2026-09-19T07:31:52Z",
        last_reason: "输出按严重度排序，包含文件行号、最小复现条件及回归测试建议。"
      },
      instructions: `# Code Review Skill (v0.1.2)

## Review Focus
Prioritize concrete findings over generic summaries:
- Correctness bugs, edge cases, and regressions
- Security vulnerabilities (injection, unsafe paths, leaked secrets)
- Async, concurrency, resource leaks, and API contract mismatches

## Output Format
1. Findings ordered by severity (High / Medium / Low) with file & line references
2. For every High severity finding, include:
   - Minimal reproduction condition
   - Copy-pasteable regression test case
3. Open questions, assumptions, and residual risks`,
      diff: {
        from_version: "0.1.1",
        to_version: "0.1.2",
        lines: [
          { type: "ctx", text: "## Output Format" },
          { type: "ctx", text: "1. Findings ordered by severity (High / Medium / Low) with file & line references" },
          { type: "del", text: "2. Suggested fix in plain text" },
          { type: "add", text: "2. For every High severity finding, include:" },
          { type: "add", text: "   - Minimal reproduction condition" },
          { type: "add", text: "   - Copy-pasteable regression test case" },
          { type: "ctx", text: "3. Open questions, assumptions, and residual risks" }
        ]
      },
      provenance: {
        source_count: 3,
        last_action: "merge",
        last_time: "2026-09-19T07:32:10Z",
        sources: [
          {
            time: "2026-09-19T07:32:10Z",
            action: "merge",
            decision: {
              action: "merge",
              reason: "相似度 0.84 命中 code_review，用户给出了可复用的高危审查输出规范。"
            },
            messages: [
              { role: "user", content: "帮我 review 一下 export_worker.py 的内存泄漏问题。" },
              { role: "assistant", content: "发现 142 行存在无界 list 缓存，建议改成流式写出。" },
              { role: "user", content: "以后做 code review 时，高危问题必须附带最小复现条件和可直接粘贴的回归测试用例。" }
            ]
          }
        ]
      },
      eval: {
        status: "healthy",
        reasons: ["3 replay samples evaluated", "active pass rate 75%, candidate 100%", "high usage rate (11/12 when relevant)"],
        pass_rate: 0.75,
        rule_count: 4,
        rules: [
          { rule_id: "response_nonempty", kind: "programmatic", label: "非空回复" },
          { rule_id: "severity_ordered", kind: "programmatic", label: "按严重度分级输出" },
          { rule_id: "repro_and_test", kind: "llm_binary", label: "高危项含复现与回归测试" },
          { rule_id: "skill_alignment", kind: "llm_binary", label: "符合整体 Skill 规范" }
        ],
        replay_matrix: [
          { sample_id: "RP-01", title: "导出脚本 OOM 审查", results: [true, true, false, true] },
          { sample_id: "RP-02", title: "鉴权中间件路径穿越", results: [true, true, true, true] },
          { sample_id: "RP-03", title: "并发锁死锁排查", results: [true, true, false, true] }
        ],
        candidate_eval: {
          candidate_count: 2,
          active_score: 0.75,
          candidate_score: 1.0,
          best_candidate: {
            variant_id: "cand-v0.1.3-repro",
            mutation_type: "failure_driven_refinement",
            summary: "显式将“最小复现 + 回归测试”提升至顶部硬约束并给出输出模板，3 条历史 Replay 全部通过。"
          }
        },
        promotion: {
          promoted: true,
          status: "champion_ready",
          reason: "Candidate 在 3 条真实 Replay 上得分 +25% (75% -> 100%)，零硬失败，等待人工批准晋升。"
        }
      }
    },
    {
      name: "政府报告撰写-正式书面化与政策结合",
      description: "撰写政府工作报告、调研材料与正式汇报：默认先给可直接使用的初稿，结合政策口径与关键数据指标。",
      when_to_use: "用户要求撰写政府报告、正式工作汇报、调研材料或政务总结时使用。",
      source: "project",
      context: "inline",
      version: "0.1.1",
      tags: ["writing", "policy", "report"],
      usage: {
        retrieved: 5,
        relevant: 3,
        used: 3,
        last_retrieved: "2026-09-19T06:53:05Z",
        last_used: "2026-07-09T16:49:31Z",
        last_reason: "按六段式结构直接输出初稿并补充关键数据指标。"
      },
      instructions: `# 政府报告撰写规范 (v0.1.1)

1. 默认直接提供可用初稿，避免连续追问。
2. 结构按「标题、背景、主要情况、问题分析、工作举措、下一步计划」组织。
3. 语言正式克制，避免营销化表述；必须结合可量化数据指标而非纯概念描述。`,
      diff: {
        from_version: "0.1.0",
        to_version: "0.1.1",
        lines: [
          { type: "ctx", text: "2. 结构按「标题、背景、主要情况、问题分析、工作举措、下一步计划」组织。" },
          { type: "del", text: "3. 语言正式克制，避免营销化表述。" },
          { type: "add", text: "3. 语言正式克制，避免营销化表述；必须结合可量化数据指标而非纯概念描述。" }
        ]
      },
      provenance: {
        source_count: 2,
        last_action: "add",
        last_time: "2026-07-09T16:49:31Z",
        sources: [
          {
            time: "2026-07-09T16:49:31Z",
            action: "add",
            decision: { action: "add", reason: "用户明确给出跨任务可复用的报告结构与文风约束。" },
            messages: [
              { role: "user", content: "以后写政府报告、工作汇报时，默认先给可用初稿，按六段式组织，语言正式克制，并加入关键数据指标。" }
            ]
          }
        ]
      },
      eval: {
        status: "incubating",
        reasons: ["2 replay samples collected", "observing stability before champion promotion"],
        pass_rate: 0.88,
        rule_count: 3,
        rules: [
          { rule_id: "response_nonempty", kind: "programmatic", label: "非空回复" },
          { rule_id: "six_sections", kind: "programmatic", label: "包含标准六段结构" },
          { rule_id: "data_metrics", kind: "llm_binary", label: "含数据指标且语言克制" }
        ],
        replay_matrix: [
          { sample_id: "RP-01", title: "季度数字化转型汇报", results: [true, true, true] },
          { sample_id: "RP-02", title: "营商环境调研材料", results: [true, true, false] }
        ],
        candidate_eval: {
          candidate_count: 1,
          active_score: 0.83,
          candidate_score: 0.94,
          best_candidate: {
            variant_id: "cand-v0.1.2-metrics",
            mutation_type: "clarity_patch",
            summary: "在“主要情况”段强制增加数据占位与同比口径提示。"
          }
        },
        promotion: {
          promoted: false,
          status: "incubating",
          reason: "样本数仍在观察期（需 ≥ 3 条真实 Replay），暂不触发 Champion 晋升。"
        }
      }
    },
    {
      name: "webnovel-writing",
      description: "长篇中文网文创作工作流：大纲节拍、人物弧光与章节连贯性控制。",
      when_to_use: "用户要求创作或续写中文网络小说、设计网文大纲时使用。",
      source: "project",
      context: "fork",
      version: "0.1.0",
      tags: ["creative", "fork-subagent"],
      usage: {
        retrieved: 11,
        relevant: 2,
        used: 0,
        last_retrieved: "2026-09-19T07:31:46Z",
        last_used: "",
        last_reason: "被检索 11 次但实际使用 0 次，建议收窄 when-to-use 关键词或归档。"
      },
      instructions: `# Chinese WebNovel Skill\n\n采用 fork 模式在隔离上下文中生成章节节拍与人物状态，避免污染主会话。`,
      diff: null,
      provenance: { source_count: 0, last_action: "", last_time: "", sources: [] },
      eval: {
        status: "watch",
        reasons: ["retrieved 11 times with 0 actual uses — candidate for stale pruning"],
        pass_rate: 0.0,
        rule_count: 2,
        rules: [
          { rule_id: "response_nonempty", kind: "programmatic", label: "非空回复" },
          { rule_id: "skill_alignment", kind: "llm_binary", label: "符合网文节拍要求" }
        ],
        replay_matrix: [],
        candidate_eval: { candidate_count: 0 },
        promotion: { promoted: false, status: "watch", reason: "高召回零使用，触发 Stale 观察告警。" }
      }
    }
  ],

  benchmarks: {
    summary: {
      total_tasks: 665,
      gaia_pass1: 53.3,
      gaia_no_fold: 44.7,
      gaia_baseline_hira: 42.1,
      hle_pass1: 20.2,
      hle_baseline_hira: 13.6
    },
    breakdown: [
      { dataset: "GAIA", category: "Text", passed: 60, total: 103, pass1: 58.3 },
      { dataset: "GAIA", category: "File", passed: 20, total: 38, pass1: 52.6 },
      { dataset: "GAIA", category: "Multimodal (MM)", passed: 8, total: 24, pass1: 33.3 },
      { dataset: "GAIA", category: "All (165)", passed: 88, total: 165, pass1: 53.3, highlight: true },
      { dataset: "HLE", category: "Text", passed: 84, total: 387, pass1: 21.7 },
      { dataset: "HLE", category: "Multimodal (MM)", passed: 17, total: 113, pass1: 15.0 },
      { dataset: "HLE", category: "All (500)", passed: 101, total: 500, pass1: 20.2, highlight: true }
    ]
  }
};
