(() => {
  const DEMO = window.EVO_DEMO_DATA;
  const state = {
    mode: "demo", // "live" | "demo"
    liveAvailable: false,
    liveConfigured: false,
    activeTab: "runtime",
    memoryTab: "episode",
    inspectorTab: "doc",
    runtime: structuredClone(DEMO.runtime),
    foldedMemory: structuredClone(DEMO.folded_memory),
    skills: structuredClone(DEMO.skills),
    selectedSkillName: DEMO.skills[0]?.name || "",
    evalReport: null,
    busy: false,
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function api(path, options = {}) {
    const resp = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    return data;
  }

  /* ---------- Mode & Bootstrap ---------- */
  async function init() {
    bindEvents();
    renderScenarios();
    renderBenchmarks();

    try {
      const status = await api("/api/status");
      state.liveAvailable = true;
      state.liveConfigured = Boolean(status.configured);
      if (state.liveConfigured) {
        await switchMode("live", status);
      } else {
        await switchMode("demo");
        toast("检测到本地服务但未配置 API Key，已自动启用交互式 Demo 模式");
      }
    } catch {
      state.liveAvailable = false;
      await switchMode("demo");
    }
  }

  async function switchMode(targetMode, prefetchedStatus = null) {
    state.mode = targetMode;
    const pill = $("#mode-pill");
    const toggleBtn = $("#toggle-demo-btn");

    if (targetMode === "live") {
      pill.textContent = "LIVE RUNTIME";
      pill.className = "pill mode-pill live";
      toggleBtn.textContent = "切换 Demo 演示";
      try {
        const status = prefetchedStatus || (await api("/api/status"));
        const [studio, skillsRes, evalRes] = await Promise.all([
          api("/api/studio/state"),
          api("/api/skills"),
          api("/api/eval/report"),
        ]);
        state.runtime = { ...status, ...(studio.runtime || {}) };
        state.foldedMemory = studio.folded_memory || DEMO.folded_memory;
        state.skills = skillsRes.skills?.length ? skillsRes.skills : structuredClone(DEMO.skills);
        state.evalReport = evalRes.report || null;
        state.selectedSkillName = state.skills[0]?.name || "";
      } catch (err) {
        toast(`Live 状态拉取失败：${err.message}`);
      }
    } else {
      pill.textContent = "INTERACTIVE DEMO";
      pill.className = "pill mode-pill demo";
      toggleBtn.textContent = state.liveConfigured ? "切回 Live 运行时" : "Demo 模式 (免 Key)";
      state.runtime = structuredClone(DEMO.runtime);
      state.foldedMemory = structuredClone(DEMO.folded_memory);
      state.skills = structuredClone(DEMO.skills);
      state.selectedSkillName = state.skills[0]?.name || "";
    }

    renderRuntimePanels();
    renderSkillLab();
  }

  /* ---------- Tab 1: Runtime X-Ray ---------- */
  function renderRuntimePanels() {
    const r = state.runtime;
    $("#meta-session").textContent = r.session_id || "—";
    $("#meta-model").textContent = r.model || "—";
    $("#meta-provider").textContent = r.provider || "—";
    $("#meta-auto-evo").textContent = r.auto_skill_evolution === false ? "OFF" : "ON";

    $$("#permission-switch button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === (r.permission_mode || "acceptEdits"));
    });

    const totalIn = r.tokens?.input || 0;
    const totalOut = r.tokens?.output || 0;
    $("#token-counter").textContent = `Tokens: ${(totalIn + totalOut).toLocaleString()}`;

    const pct = Math.min(100, Math.round((r.context_utilization || 0) * 100));
    $("#ctx-pct").textContent = `${pct}%`;
    $("#ctx-bar").style.width = `${pct}%`;
    $("#ctx-detail").textContent = `${(r.last_input_tokens || totalIn).toLocaleString()} / ${(r.effective_window || 108000).toLocaleString()} tokens`;
    $("#fold-count-badge").textContent = `Folds: ${r.fold_count || 0}`;

    const hits = r.last_retrieved_skills || [];
    $("#retrieved-count").textContent = `${hits.length} hits`;
    const hitsEl = $("#skill-hits");
    if (!hits.length) {
      hitsEl.innerHTML = `<div class="muted">本轮未检索到匹配 Skill</div>`;
    } else {
      hitsEl.innerHTML = hits
        .map((h) => {
          const score = typeof h.score === "number" ? h.score.toFixed(2) : "—";
          const usedBadge = h.used
            ? `<span class="badge badge-green">used</span>`
            : `<span class="badge badge-muted">score ${score}</span>`;
          return `<div class="hit-item"><code>${esc(h.name)}</code>${usedBadge}</div>`;
        })
        .join("");
    }

    renderMemoryInspector();
  }

  function renderMemoryInspector() {
    const mem = state.foldedMemory;
    const body = $("#memory-body");
    if (!mem) {
      body.innerHTML = `<div class="muted">当前会话尚未触发记忆折叠，可点击“主动折叠记忆”体验。</div>`;
      return;
    }
    $("#memory-source-badge").textContent = mem._source === "live_session" ? "live" : mem.trigger || "snapshot";

    if (state.memoryTab === "episode") {
      const ep = mem.episode_memory || {};
      const events = (ep.key_events || [])
        .map((e) => `<li><strong>Step ${esc(e.step)}:</strong> ${esc(e.description)}<br><span class="muted">${esc(e.outcome)}</span></li>`)
        .join("");
      body.innerHTML = `
        <div class="mem-box"><h4>Task</h4><div>${esc(ep.task_description || "—")}</div></div>
        <div class="mem-box"><h4>Key Events</h4><ul>${events || "<li>暂无</li>"}</ul></div>
        <div class="mem-box"><h4>Current Progress</h4><div>${esc(ep.current_progress || "—")}</div></div>
      `;
    } else if (state.memoryTab === "working") {
      const wm = mem.working_memory || {};
      const actions = (wm.next_actions || []).map((a) => `<li>${esc(a)}</li>`).join("");
      body.innerHTML = `
        <div class="mem-box"><h4>Immediate Goal</h4><div>${esc(wm.immediate_goal || "无阻塞子目标")}</div></div>
        <div class="mem-box"><h4>Challenges</h4><div>${esc(wm.current_challenges || "—")}</div></div>
        <div class="mem-box"><h4>Next Actions</h4><ul>${actions || "<li>暂无待办</li>"}</ul></div>
      `;
    } else {
      const tm = mem.tool_memory || {};
      const tools = (tm.tools_used || [])
        .map((t) => `<li><code>${esc(t.tool_name)}</code>: ${esc(t.experience || t.response_pattern || "")}</li>`)
        .join("");
      const rules = (tm.derived_rules || []).map((r) => `<li>${esc(r)}</li>`).join("");
      body.innerHTML = `
        <div class="mem-box"><h4>Tool Experience</h4><ul>${tools || "<li>暂无</li>"}</ul></div>
        <div class="mem-box"><h4>Derived Rules</h4><ul>${rules || "<li>暂无</li>"}</ul></div>
      `;
    }
  }

  function renderScenarios() {
    $("#scenario-list").innerHTML = DEMO.scenarios
      .map(
        (s) => `
      <button class="scenario-card" data-scenario="${esc(s.id)}">
        <div class="scenario-card-head">
          <strong>${esc(s.title)}</strong>
          <span class="badge badge-blue">${esc(s.badge)}</span>
        </div>
        <p>${esc(s.desc)}</p>
      </button>
    `
      )
      .join("");
  }

  function appendTraceHtml(html) {
    const banner = $("#welcome-banner");
    if (banner) banner.style.display = "none";
    const list = $("#trace-list");
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html.trim();
    list.appendChild(wrapper.firstElementChild);
    const scroller = $("#trace-scroll");
    scroller.scrollTop = scroller.scrollHeight;
  }

  async function playScenario(scenarioId) {
    const sc = DEMO.scenarios.find((s) => s.id === scenarioId);
    if (!sc || state.busy) return;
    state.busy = true;
    appendTraceHtml(`<div class="msg-user">${esc(sc.prompt)}</div>`);

    for (const step of sc.steps) {
      await new Promise((r) => setTimeout(r, 360));
      if (step.kind === "trace") {
        appendTraceHtml(`
          <div class="trace-step ${step.status === "warn" ? "warn" : ""}">
            <div class="trace-step-head"><code>⚡ ${esc(step.tool)}</code><span>${esc(step.args)}</span></div>
            <div class="muted">${esc(step.detail)}</div>
          </div>
        `);
      } else if (step.kind === "fold") {
        appendTraceHtml(`
          <div class="fold-divider">
            <div><strong>✦ Autonomous Memory Folding (${esc(step.trigger)})</strong><br>${esc(step.summary)}</div>
            <span class="badge badge-amber">${step.before_pct}% → ${step.after_pct}%</span>
          </div>
        `);
      } else if (step.kind === "approval") {
        appendTraceHtml(`
          <div class="approval-card">
            <strong>🛡 Runtime Permission Guard (${esc(step.mode)})</strong>
            <div>拦截目标：<code>${esc(step.tool)}</code> → <code>${esc(step.target)}</code></div>
            <div class="muted" style="margin-top:4px">${esc(step.reason)}</div>
          </div>
        `);
      } else if (step.kind === "assistant") {
        appendTraceHtml(`
          <div class="msg-assistant">
            <div class="msg-assistant-head">
              <strong>EvoHarness Agent</strong>
              <span>${step.response_ms} ms · in ${step.tokens.input} / out ${step.tokens.output}</span>
            </div>
            <div class="msg-assistant-body">${esc(step.text)}</div>
          </div>
        `);
      } else if (step.kind === "evolved") {
        appendTraceHtml(`
          <div class="evolved-banner">
            <div>
              <strong>✨ Online Skill Evolution (${esc(step.action)})</strong> ·
              <code>${esc(step.skill)}</code> ${esc(step.version_before)} → ${esc(step.version_after)}<br>
              <span class="muted">${esc(step.reason)}</span>
            </div>
            <button class="btn btn-ghost btn-xs" data-open-skill="${esc(step.skill)}">查看 Diff →</button>
          </div>
        `);
      }
    }

    if (sc.after_runtime) {
      Object.assign(state.runtime, sc.after_runtime);
      renderRuntimePanels();
    }
    state.busy = false;
  }

  async function handleSend(message) {
    if (!message.trim() || state.busy) return;
    appendTraceHtml(`<div class="msg-user">${esc(message)}</div>`);

    if (state.mode === "demo") {
      await new Promise((r) => setTimeout(r, 420));
      const looksLikeFeedback = /以后|每次|不要|必须|规范|记住/.test(message);
      appendTraceHtml(`
        <div class="msg-assistant">
          <div class="msg-assistant-head"><strong>EvoHarness Agent (Demo Mode)</strong><span>380 ms</span></div>
          <div class="msg-assistant-body">当前处于免 API Key 的 <strong>Interactive Demo 模式</strong>。你刚才输入了：\n「${esc(message)}」\n\n配置项目根目录 <code>.env</code> 并运行 <code>python -m web_server</code> 即可直连真实大模型与本地工具链；也可以点击左侧 3 个剧本体验完整轨迹。</div>
        </div>
      `);
      if (looksLikeFeedback) {
        appendTraceHtml(`
          <div class="evolved-banner">
            <div><strong>✨ 检测到稳定反馈信号 (Demo 模拟)</strong><br><span class="muted">在 Live 模式下，此消息会进入 Pending Window → Extractor → Maintainer 自动沉淀为 SKILL.md。</span></div>
            <button class="btn btn-ghost btn-xs" data-open-skill="code_review">打开进化台 →</button>
          </div>
        `);
      }
      return;
    }

    state.busy = true;
    $("#btn-send").disabled = true;
    $("#btn-send").textContent = "执行中…";
    try {
      const res = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      if (res.folded_now) {
        appendTraceHtml(`
          <div class="fold-divider">
            <div><strong>✦ Session Memory Folded</strong><br>本轮已触发三层结构化会话记忆折叠，右侧可查看最新状态。</div>
            <span class="badge badge-amber">Folds: ${res.runtime?.fold_count || 1}</span>
          </div>
        `);
      }
      appendTraceHtml(`
        <div class="msg-assistant">
          <div class="msg-assistant-head">
            <strong>EvoHarness Agent</strong>
            <span>${res.response_ms || 0} ms · in ${res.tokens?.input || 0} / out ${res.tokens?.output || 0}</span>
          </div>
          <div class="msg-assistant-body">${esc(res.text || "(空回复)")}</div>
        </div>
      `);

      for (const ev of res.new_provenance || []) {
        if (ev.action === "add" || ev.action === "merge") {
          appendTraceHtml(`
            <div class="evolved-banner">
              <div><strong>✨ Online Skill Evolution (${esc(ev.action)})</strong> · <code>${esc(ev.skill)}</code><br><span class="muted">${esc(ev.decision?.reason || "已自动沉淀规则")}</span></div>
              <button class="btn btn-ghost btn-xs" data-open-skill="${esc(ev.skill)}">查看 Skill →</button>
            </div>
          `);
        }
      }

      if (res.runtime) state.runtime = { ...state.runtime, ...res.runtime };
      if (res.folded_memory) state.foldedMemory = res.folded_memory;
      renderRuntimePanels();
    } catch (err) {
      toast(`执行失败：${err.message}`);
    } finally {
      state.busy = false;
      $("#btn-send").disabled = false;
      $("#btn-send").textContent = "发送执行";
    }
  }

  /* ---------- Tab 2: Skill Evolution & Eval Lab ---------- */
  function statusBadge(status) {
    const map = {
      healthy: "badge-green",
      incubating: "badge-blue",
      watch: "badge-amber",
      unobserved: "badge-muted",
    };
    return `<span class="badge ${map[status] || "badge-muted"}">${esc(status || "unobserved")}</span>`;
  }

  function renderSkillLab() {
    $("#skills-total-badge").textContent = String(state.skills.length);
    $("#skill-list").innerHTML = state.skills
      .map((sk) => {
        const active = sk.name === state.selectedSkillName ? "active" : "";
        const u = sk.usage || {};
        return `
          <button class="skill-item ${active}" data-skill="${esc(sk.name)}">
            <div class="skill-item-top">
              <strong>${esc(sk.name)}</strong>
              ${statusBadge(sk.eval?.status)}
            </div>
            <div class="muted">${esc((sk.description || "").slice(0, 72))}</div>
            <div class="funnel-row">
              <span>v${esc(sk.version || "0.1.0")}</span>
              <span>ret:${u.retrieved || 0}</span>
              <span>rel:${u.relevant || 0}</span>
              <span>used:${u.used || 0}</span>
            </div>
          </button>
        `;
      })
      .join("");

    const selected = state.skills.find((s) => s.name === state.selectedSkillName) || state.skills[0];
    if (!selected) return;
    state.selectedSkillName = selected.name;
    $("#selected-skill-title").textContent = `${selected.name} · v${selected.version || "0.1.0"}`;
    $("#selected-skill-desc").textContent = selected.description || "";

    renderInspectorBody(selected);
    renderEvalBody(selected);
  }

  function renderInspectorBody(skill) {
    const body = $("#inspector-body");
    if (state.inspectorTab === "doc") {
      body.innerHTML = `<pre class="code-block">${esc(skill.instructions || skill.raw_markdown || "(暂无正文)")}</pre>`;
      return;
    }

    if (state.inspectorTab === "diff") {
      if (skill.diff && skill.diff.lines) {
        const lines = skill.diff.lines
          .map((l) => `<div class="diff-line ${esc(l.type)}">${l.type === "add" ? "+ " : l.type === "del" ? "- " : "  "}${esc(l.text)}</div>`)
          .join("");
        body.innerHTML = `
          <div class="diff-box">
            <div class="diff-head">SKILL.md · v${esc(skill.diff.from_version)} → v${esc(skill.diff.to_version)}</div>
            ${lines}
          </div>
        `;
      } else if (skill.history && skill.history.length) {
        const latest = skill.history[skill.history.length - 1];
        body.innerHTML = `
          <div class="diff-box">
            <div class="diff-head">演化前快照 (${skill.history.length} 个历史版本)</div>
            <pre class="code-block" style="border:none">${esc(JSON.stringify(latest, null, 2))}</pre>
          </div>
        `;
      } else {
        body.innerHTML = `<div class="muted">该 Skill 尚无演化版本 Diff（首次创建或未触发 merge）。</div>`;
      }
      return;
    }

    const sources = skill.provenance?.sources || [];
    if (!sources.length) {
      body.innerHTML = `<div class="muted">该 Skill 暂无在线对话 Provenance 溯源记录。</div>`;
      return;
    }
    body.innerHTML = sources
      .map((src) => {
        const msgs = (src.messages || [])
          .slice(-4)
          .map((m) => `<div class="prov-msg ${esc(m.role)}"><strong>${esc(m.role)}:</strong> ${esc(String(m.content || "").slice(0, 260))}</div>`)
          .join("");
        return `
          <div class="prov-card">
            <div class="xray-row">
              <span class="badge badge-green">${esc(src.action || "event")}</span>
              <span class="muted">${esc(src.time || "")}</span>
            </div>
            <div class="muted">${esc(src.decision?.reason || "")}</div>
            ${msgs}
          </div>
        `;
      })
      .join("");
  }

  function renderEvalBody(skill) {
    const ev = skill.eval || {};
    const rules = ev.rules || [];
    const matrix = ev.replay_matrix || [];
    const cand = ev.candidate_eval || {};
    const promo = ev.promotion || {};

    let matrixHtml = `<div class="muted">暂无 Replay 样本（点击右上角“运行在线评测”或等待真实对话积累）。</div>`;
    if (matrix.length && rules.length) {
      const th = rules.map((r) => `<th>${esc(r.label)}<br><span class="muted">${esc(r.kind)}</span></th>`).join("");
      const rows = matrix
        .map((row) => {
          const cells = row.results
            .map((ok) => `<td class="${ok ? "cell-pass" : "cell-fail"}">${ok ? "✓ PASS" : "✕ FAIL"}</td>`)
            .join("");
          return `<tr><td><code>${esc(row.sample_id)}</code> ${esc(row.title)}</td>${cells}</tr>`;
        })
        .join("");
      matrixHtml = `<table class="matrix-table"><thead><tr><th>Replay Sample</th>${th}</tr></thead><tbody>${rows}</tbody></table>`;
    } else if (rules.length) {
      matrixHtml = `
        <table class="matrix-table">
          <thead><tr><th>Compiled Rule</th><th>Kind</th><th>Status</th></tr></thead>
          <tbody>
            ${rules.map((r) => `<tr><td>${esc(r.label || r.rule_id)}</td><td><code>${esc(r.kind)}</code></td><td>${statusBadge(ev.status)}</td></tr>`).join("")}
          </tbody>
        </table>
      `;
    }

    const activePct = Math.round((cand.active_score ?? ev.pass_rate ?? 0) * 100);
    const candPct = Math.round((cand.candidate_score ?? activePct / 100) * 100);
    const hasCand = Boolean(cand.best_candidate && cand.best_candidate.variant_id);

    $("#eval-body").innerHTML = `
      <div class="eval-split">
        <div class="table-wrap" style="padding:0">${matrixHtml}</div>
        <div class="champion-box">
          <div class="xray-row"><strong>Champion Promotion Gate</strong>${statusBadge(promo.status || ev.status)}</div>
          <div class="score-compare">
            <span>Active ${activePct}%</span>
            <span class="arrow">→</span>
            <span class="new">${hasCand ? `Candidate ${candPct}%` : "No Candidate"}</span>
          </div>
          <div class="muted">${esc(promo.reason || (ev.reasons || []).join(" · ") || "等待更多在线证据")}</div>
          ${hasCand ? `<div class="mem-box"><h4>Best Candidate · ${esc(cand.best_candidate.variant_id)}</h4><div>${esc(cand.best_candidate.summary || cand.best_candidate.mutation_type || "")}</div></div>` : ""}
          <button class="btn btn-primary btn-sm" id="promote-btn" ${hasCand ? "" : "disabled"}>
            ✓ 人工确认晋升为正式版 (Promote Champion)
          </button>
        </div>
      </div>
    `;

    const promoteBtn = $("#promote-btn");
    if (promoteBtn) {
      promoteBtn.addEventListener("click", () => {
        toast(`已确认 Champion 候选版（保守模式：生产写入需在本地审阅 SKILL.md 落盘）`);
      });
    }
  }

  /* ---------- Tab 3: Benchmarks ---------- */
  function renderBenchmarks() {
    const b = DEMO.benchmarks;
    const s = b.summary;
    $("#bench-kpis").innerHTML = `
      <div class="kpi-card"><span>总评测长程任务</span><strong>${s.total_tasks}</strong><small>GAIA 165 + HLE 500</small></div>
      <div class="kpi-card"><span>GAIA Pass@1 (开启折叠)</span><strong>${s.gaia_pass1}%</strong><small>vs HiRA 基线 +${(s.gaia_pass1 - s.gaia_baseline_hira).toFixed(1)}%</small></div>
      <div class="kpi-card"><span>记忆折叠消融净收益</span><strong>+${(s.gaia_pass1 - s.gaia_no_fold).toFixed(1)}%</strong><small>关闭后降至 ${s.gaia_no_fold}%</small></div>
      <div class="kpi-card"><span>HLE Pass@1 (500 题)</span><strong>${s.hle_pass1}%</strong><small>vs HiRA 基线 +${(s.hle_pass1 - s.hle_baseline_hira).toFixed(1)}%</small></div>
    `;

    const bars = [
      { label: "EvoHarness + 自主会话记忆折叠", val: s.gaia_pass1, cls: "primary" },
      { label: "EvoHarness (关闭记忆折叠 · Ablation)", val: s.gaia_no_fold, cls: "muted" },
      { label: "HiRA Baseline", val: s.gaia_baseline_hira, cls: "base" },
    ];
    $("#ablation-chart").innerHTML = bars
      .map(
        (bar) => `
      <div>
        <div class="bar-row-label"><span>${esc(bar.label)}</span><strong>${bar.val}%</strong></div>
        <div class="bar-track"><div class="bar-fill ${bar.cls}" style="width:${Math.min(100, bar.val * 1.5)}%"></div></div>
      </div>
    `
      )
      .join("");

    $("#bench-table tbody").innerHTML = b.breakdown
      .map(
        (row) => `
      <tr class="${row.highlight ? "row-highlight" : ""}">
        <td>${esc(row.dataset)}</td>
        <td>${esc(row.category)}</td>
        <td><code>${row.passed} / ${row.total}</code></td>
        <td><strong>${row.pass1.toFixed(1)}%</strong></td>
      </tr>
    `
      )
      .join("");
  }

  /* ---------- Event Binding ---------- */
  function bindEvents() {
    $$(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        $$(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
        $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${state.activeTab}`));
      });
    });

    $("#toggle-demo-btn").addEventListener("click", async () => {
      if (state.mode === "live") {
        await switchMode("demo");
        toast("已切换到交互式 Demo 模式（无需 API Key）");
      } else if (state.liveConfigured) {
        await switchMode("live");
        toast("已切回本地 Live Runtime 模式");
      } else {
        toast("本地未配置 API Key，请在项目根目录 .env 中填写后再重启 web_server");
      }
    });

    $$("#permission-switch button").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const mode = btn.dataset.mode;
        if (state.mode === "live") {
          try {
            const res = await api("/api/session/mode", { method: "POST", body: JSON.stringify({ mode }) });
            state.runtime = { ...state.runtime, ...res.runtime };
          } catch (err) {
            toast(err.message);
            return;
          }
        } else {
          state.runtime.permission_mode = mode;
        }
        renderRuntimePanels();
        toast(`权限模式已切换为 ${mode}`);
      });
    });

    $("#scenario-list").addEventListener("click", (e) => {
      const card = e.target.closest(".scenario-card");
      if (card) playScenario(card.dataset.scenario);
    });

    $("#trace-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-open-skill]");
      if (!btn) return;
      state.selectedSkillName = btn.dataset.openSkill;
      state.inspectorTab = "diff";
      $$("#inspector-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.itab === "diff"));
      renderSkillLab();
      document.querySelector('.tab-btn[data-tab="evolution"]').click();
    });

    $("#chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#chat-input");
      const msg = input.value.trim();
      if (!msg) return;
      input.value = "";
      handleSend(msg);
    });

    $("#chat-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        $("#chat-form").requestSubmit();
      }
    });

    $("#btn-trigger-fold").addEventListener("click", async () => {
      if (state.mode === "demo") {
        await playScenario("fold");
        return;
      }
      try {
        toast("正在执行三层结构化会话记忆折叠…");
        const res = await api("/api/session/compact", { method: "POST", body: "{}" });
        state.runtime = { ...state.runtime, ...res.runtime };
        if (res.folded_memory) state.foldedMemory = res.folded_memory;
        renderRuntimePanels();
        toast("记忆折叠完成");
      } catch (err) {
        toast(`折叠失败：${err.message}`);
      }
    });

    $("#reset-session-btn").addEventListener("click", async () => {
      $("#trace-list").innerHTML = "";
      const banner = $("#welcome-banner");
      if (banner) banner.style.display = "block";
      if (state.mode === "live") {
        try {
          const res = await api("/api/session/reset", { method: "POST", body: "{}" });
          state.runtime = { ...state.runtime, ...res.runtime };
          renderRuntimePanels();
        } catch (err) {
          toast(err.message);
        }
      }
      toast("会话已重置");
    });

    $$("#memory-tabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.memoryTab = btn.dataset.mem;
        $$("#memory-tabs button").forEach((b) => b.classList.toggle("active", b === btn));
        renderMemoryInspector();
      });
    });

    $("#skill-list").addEventListener("click", (e) => {
      const item = e.target.closest(".skill-item");
      if (!item) return;
      state.selectedSkillName = item.dataset.skill;
      renderSkillLab();
    });

    $$("#inspector-tabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.inspectorTab = btn.dataset.itab;
        $$("#inspector-tabs button").forEach((b) => b.classList.toggle("active", b === btn));
        const selected = state.skills.find((s) => s.name === state.selectedSkillName);
        if (selected) renderInspectorBody(selected);
      });
    });

    $("#run-eval-btn").addEventListener("click", async () => {
      const btn = $("#run-eval-btn");
      btn.disabled = true;
      btn.textContent = "评测中…";
      try {
        if (state.mode === "live") {
          const res = await api("/api/eval/run", {
            method: "POST",
            body: JSON.stringify({ use_llm_judge: true }),
          });
          state.evalReport = res.report;
          if (res.skills?.length) state.skills = res.skills;
          renderSkillLab();
          toast("在线 /skill-eval 评测完成并已刷新报告");
        } else {
          await new Promise((r) => setTimeout(r, 600));
          renderSkillLab();
          toast("Demo 模式：已完成 Replay × Rules 评测与 Candidate 对比");
        }
      } catch (err) {
        toast(`评测失败：${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "▶ 运行在线评测";
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
