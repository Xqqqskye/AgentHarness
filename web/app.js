(() => {
  const DEMO = { ...window.EVO_DEMO_DATA, ...window.EVO_ECOMMERCE };
  const state = {
    mode: "demo", // "live" | "demo"
    liveAvailable: false,
    liveConfigured: false,
    catalog: null,
    marketplaces: [],
    activeTab: "runtime",
    memoryTab: "episode",
    inspectorTab: "doc",
    runtime: structuredClone(DEMO.runtime),
    foldedMemory: null,
    memoryHits: [],
    lastReport: "",
    liveReport: "",
    demo: { report: "", evolved: false },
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

    if (!["localhost", "127.0.0.1"].includes(location.hostname)) {
      await switchMode("demo");
      return;
    }
    try {
      const status = await api("/api/status");
      state.liveAvailable = true;
      state.liveConfigured = Boolean(status.configured);
      state.catalog = status.catalog;
      state.marketplaces = status.marketplaces || [];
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
        state.catalog = status.catalog;
        state.marketplaces = status.marketplaces || [];
        const [studio, skillsRes, evalRes] = await Promise.all([
          api("/api/studio/state"),
          api("/api/skills"),
          api("/api/eval/report"),
        ]);
        state.runtime = { ...status, ...(studio.runtime || {}) };
        state.foldedMemory = studio.folded_memory;
        state.memoryHits = studio.memory_hits || [];
        state.skills = skillsRes.skills || [];
        state.lastReport = state.liveReport;
        state.evalReport = evalRes.report || null;
        const memories = await api("/api/memories");
        setPreferences(memories.user);
        state.selectedSkillName = state.skills[0]?.name || "";
      } catch (err) {
        await switchMode("demo");
        toast(`Live 状态拉取失败：${err.message}`);
        return;
      }
    } else {
      pill.textContent = "INTERACTIVE DEMO";
      pill.className = "pill mode-pill demo";
      toggleBtn.textContent = state.liveConfigured ? "切回 Live 运行时" : "Demo 模式 (免 Key)";
      state.runtime = structuredClone(state.demo.runtime || DEMO.runtime);
      state.foldedMemory = state.demo.folded || null;
      state.memoryHits = state.demo.memoryHits || [];
      state.lastReport = state.demo.report;
      state.skills = structuredClone(DEMO.skills);
      if (state.demo.evolved) state.skills[0] = structuredClone(DEMO.evolved);
      if (state.demo.evaluation) state.skills[0].eval = state.demo.evaluation;
      setPreferences(state.demo.preferences);
      state.selectedSkillName = state.skills[0]?.name || "";
    }

    renderCatalogSource();
    renderRuntimePanels();
    renderSkillLab();
    $("#eval-meta-text").textContent = state.mode === "demo"
      ? "用同一组合成回放验证原版与候选版。"
      : "基于真实对话溯源，用程序规则和模型评审比较候选版本。";
  }

  function renderCatalogSource() {
    const catalog = state.catalog;
    const actual = catalog && !["synthetic-demo", "unavailable"].includes(catalog.source);
    const search = $("#catalog-search");
    search.hidden = (!actual && !state.marketplaces.length) || (state.mode === "demo" && state.liveConfigured);
    const picker = search.elements.platform;
    const selected = picker.value;
    const configuredMarkets = state.marketplaces.filter((row) => row.configured);
    const pendingMarkets = state.marketplaces.filter((row) => !row.configured);
    const options = [...configuredMarkets, ...(actual ? [{ ...catalog, platform: "" }] : []), ...pendingMarkets];
    picker.replaceChildren(...options.map((source) => new Option(
      `${source.name}${source.configured ? "" : "（待配置）"}`, source.platform
    )));
    if (selected && options.some((source) => source.platform === selected)) picker.value = selected;
    else if (options.length) picker.value = options[0].platform;
    renderSelectedSource();
    const source = [catalog?.name, catalog?.currency].filter(Boolean).join(" · ");
    $("#stream-subtitle").textContent = search.hidden && state.mode === "demo" ? "合成数据演示" : "商品查询与选品分析";
    $("#catalog-note").textContent = state.mode === "demo"
      ? (search.hidden ? "Demo 的商品、销量与评论为合成数据。" : `上方可查询 ${source} 商品。以下选品剧本使用合成数据。`)
      : (catalog?.source === "woocommerce-store-api" ? `${source} 公开目录。可查询商品、公开评分和评论，店铺未公开月销量。` : source);
    $("#chat-input").placeholder = state.mode === "live"
      ? "例如：用当前店铺的数据比较 3 款家用咖啡机，附原始链接"
      : "例如：以后选品必须核对 1–2 星差评和原文证据";
  }

  function renderSelectedSource() {
    const search = $("#catalog-search");
    const key = search.elements.platform.value;
    const source = key ? state.marketplaces.find((row) => row.platform === key) : state.catalog;
    search.querySelector("button").disabled = state.busy || !source?.configured;
    search.elements.price_range.placeholder = source?.currency ? `800-1500（${source.currency}，选填）` : "价格区间（选填）";
    const credentials = {
      "bocha-web-search-api": "EVO_BOCHA_API_KEY",
      "taobao-union-api": "App Key、App Secret 和推广位 ID",
      "pdd-jinbao-api": "Client ID、Client Secret 和推广位 PID",
    }[source?.source] || "App Key 和 App Secret";
    $("#catalog-source-note").textContent = !source ? "" : !source.configured
      ? `请在本地 .env 配置 ${source.name}的 ${credentials}，然后重启工作台。`
      : source.source === "bocha-web-search-api"
        ? `${source.name} · 实时全网商品、参考价与真实差评避坑检索 · CNY`
        : key ? `${source.name} · 仅查询联盟推广商品 · 竞品评论原文不可用` : `${source.name}${source.currency ? ` · ${source.currency}` : ""}`;
  }

  function productLink(value, title) {
    if (typeof value === "string" && /^https?:\/\//i.test(value)) {
      return `<a href="${esc(value)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`;
    }
    return esc(title);
  }

  async function fetchNegativeReviews(target) {
    if (!target || state.busy) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({ q: target });
      const result = await api(`/api/catalog/reviews?${params}`);
      const items = (result.reviews || []).map((rv, idx) => `
        <article class="review-card">
          <div class="review-card-head">
            <span class="badge badge-rose">避坑线索 #${idx + 1}</span>
            <span class="badge badge-muted">${esc(rv.source || "全网口碑")}</span>
            ${rv.date ? `<span class="muted">${esc(rv.date.slice(0, 10))}</span>` : ""}
          </div>
          <div class="review-card-title">${productLink(rv.url, rv.title || target)}</div>
          <p class="review-card-quote">${esc(rv.quote || "暂无摘录")}</p>
        </article>
      `).join("");
      appendTraceHtml(`<div class="msg-assistant catalog-board">
        <div class="catalog-board-head">
          <div>
            <strong>🔍 真实差评与避坑线索 · ${esc(target)}</strong>
            <p class="muted">来源：${esc(result.name || "博查联网检索")} · 检索词：${esc(result.query || target)}</p>
          </div>
          <button type="button" class="btn btn-primary btn-xs" data-ai-prompt="${esc(`基于刚才检索到的「${target}」真实差评与避坑线索，提炼高频退货痛点，并给出 3 个高转化差异化卖点建议。`)}">✨ AI 提炼痛点卖点</button>
        </div>
        <div class="review-grid">${items || "<p class='muted'>未检索到相关差评避坑内容。</p>"}</div>
      </div>`);
    } catch (err) {
      appendTraceHtml(`<div class="trace-step warn"><strong>差评避坑检索失败</strong><br>${esc(err.message)}</div>`);
    } finally {
      setBusy(false);
    }
  }

  async function searchCatalog(event) {
    event.preventDefault();
    if (state.busy || event.currentTarget.querySelector("button").disabled) return;
    const params = new URLSearchParams(new FormData(event.currentTarget));
    for (const [key, value] of params) params.set(key, value.trim());
    const queryText = params.get("q");
    if (!queryText) return;
    setBusy(true);
    try {
      const result = await api(`/api/catalog/search?${params}`);
      const products = result.products || [];
      const priceLabels = {
        estimated_checkout: "预估到手价",
        coupon: "券后价",
        promotion: "促销价",
        listing: "销售价",
        group: "最低拼团价",
        extracted_from_web: "参考价",
      };
      const rankingLabels = {
        store_popularity: "按店内热度排序",
        taobao_sales_30d: "按近 30 天销量排序",
        jd_attributed_orders_30d: "按近 30 天引单量排序",
        pdd_relevance: "按多多进宝综合排序",
        bocha_web_relevance: "按全网热度与相关度排序",
      };

      const validPrices = products.map((p) => Number(p.price)).filter((n) => Number.isFinite(n) && n > 0);
      const minPrice = validPrices.length ? Math.min(...validPrices) : null;
      const maxPrice = validPrices.length ? Math.max(...validPrices) : null;
      const avgPrice = validPrices.length ? Math.round(validPrices.reduce((a, b) => a + b, 0) / validPrices.length) : null;
      const currencySymbol = (result.currency === "USD") ? "$" : "¥";
      const priceRangeSummary = minPrice == null ? "待详情核验" : (minPrice === maxPrice ? `${currencySymbol}${minPrice}` : `${currencySymbol}${minPrice} ~ ${currencySymbol}${maxPrice}`);

      const cards = products.map((row, index) => {
        const currency = row.currency === "USD" ? "$" : "¥";
        const priceHtml = row.price == null
          ? `<span class="prod-price muted">价格待核验</span>`
          : `<span class="prod-price"><small>${esc(priceLabels[row.price_basis] || "参考价")}</small><strong>${currency}${Number(row.price).toLocaleString()}</strong></span>`;

        const metaChips = [
          row.price_tier ? `<span class="badge badge-blue">${esc(row.price_tier)}</span>` : "",
          row.rating != null ? `<span class="badge badge-amber">★ ${esc(row.rating)}</span>` : "",
          row.monthly_sales != null ? `<span class="badge badge-green">月销 ${Number(row.monthly_sales).toLocaleString()}</span>` : "",
          row.attributed_orders_30d != null ? `<span class="badge badge-green">30天引单 ${Number(row.attributed_orders_30d).toLocaleString()}</span>` : "",
          row.sales_hint ? `<span class="badge badge-green">${esc(row.sales_hint)}</span>` : "",
          row.coupon_amount != null ? `<span class="badge badge-rose">券 ${currency}${esc(row.coupon_amount)}</span>` : "",
          row.in_stock === false ? `<span class="badge badge-rose">缺货</span>` : row.in_stock ? `<span class="badge badge-green">有货</span>` : "",
        ].filter(Boolean).join("");

        const tagsHtml = (row.tags || []).slice(0, 4)
          .map((t) => `<span class="prod-tag">${esc(t)}</span>`).join("");

        const desc = (row.description || row.snippet || "").trim();
        const shortDesc = desc.length > 150 ? `${desc.slice(0, 150)}…` : desc;
        const cleanTitle = (row.title || queryText).slice(0, 40);
        const aiPrompt = `请针对「${cleanTitle}」（来源：${row.shop || result.name}，${row.price != null ? `参考价 ${currency}${row.price}` : "价格见原文"}）做竞品卖点拆解，并结合真实差评给出我们的差异化切入建议。`;

        return `
          <article class="prod-card">
            <div class="prod-card-top">
              <div class="prod-source">
                <span class="prod-rank">#${String(index + 1).padStart(2, "0")}</span>
                ${row.site_icon ? `<img class="site-icon" src="${esc(row.site_icon)}" alt="" loading="lazy">` : ""}
                <span class="prod-shop">${esc(row.shop || result.name || "全网来源")}</span>
                ${row.date ? `<span class="muted">${esc(row.date)}</span>` : ""}
              </div>
              ${priceHtml}
            </div>
            <h3 class="prod-title">${productLink(row.url, row.title)}</h3>
            ${metaChips ? `<div class="prod-chips">${metaChips}</div>` : ""}
            ${shortDesc ? `<p class="prod-desc">${esc(shortDesc)}</p>` : ""}
            ${tagsHtml ? `<div class="prod-tags">${tagsHtml}</div>` : ""}
            <div class="prod-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-fetch-reviews="${esc(cleanTitle)}">🔍 查差评避坑</button>
              <button type="button" class="btn btn-ghost btn-xs" data-ai-prompt="${esc(aiPrompt)}">🤖 AI 深度拆解</button>
              ${row.url ? `<a class="btn btn-ghost btn-xs prod-ext-link" href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">↗ 原文</a>` : ""}
            </div>
          </article>
        `;
      }).join("");

      const date = result.collected_at ? new Date(result.collected_at).toLocaleString() : "";
      const fullReportPrompt = `请基于当前「${queryText}」在${result.name || "联网搜索"}查到的 ${products.length} 个商品/评测样本（价格区间 ${priceRangeSummary}），并自动调用差评避坑工具，按标准 5 段选品框架输出完整《${queryText}选品调研报告》。`;

      appendTraceHtml(`<div class="msg-assistant catalog-board">
        <div class="catalog-board-head">
          <div>
            <strong>📦 ${esc(queryText)} · 电商选品实时看板</strong>
            <p class="muted">${esc([result.name || state.catalog.name, rankingLabels[result.ranking_basis], date].filter(Boolean).join(" · "))}</p>
          </div>
          <div class="catalog-board-actions">
            <button type="button" class="btn btn-ghost btn-xs" data-fetch-reviews="${esc(queryText)}">🔍 查品类差评避坑</button>
            <button type="button" class="btn btn-primary btn-xs" data-ai-prompt="${esc(fullReportPrompt)}">✨ 一键 AI 生成选品报告</button>
          </div>
        </div>
        <div class="catalog-kpi-strip">
          <div class="catalog-kpi"><span>检索样本</span><strong>${products.length} 条</strong></div>
          <div class="catalog-kpi"><span>识别价格带</span><strong>${esc(priceRangeSummary)}</strong></div>
          <div class="catalog-kpi"><span>样本参考均价</span><strong>${avgPrice == null ? "—" : `${currencySymbol}${avgPrice.toLocaleString()}`}</strong></div>
          <div class="catalog-kpi"><span>数据源状态</span><strong>${esc(result.name || "实时联网")}</strong></div>
        </div>
        ${cards ? `<div class="prod-grid">${cards}</div>` : "<p class='muted'>没有找到符合条件的商品，可以尝试清空价格区间或换个关键词。</p>"}
      </div>`);
    } catch (err) {
      appendTraceHtml(`<div class="trace-step warn"><strong>商品查询失败</strong><br>${esc(err.message)}</div>`);
    } finally {
      setBusy(false);
    }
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

    $("#export-report").disabled = !state.lastReport;
    $("#preferences-form").querySelector("button").disabled = state.mode === "live" && r.permission_mode === "plan";
    $("#memory-hits").innerHTML = state.memoryHits.length
      ? state.memoryHits.map((m) => `<div class="mem-box"><h4>${m.scope === "user" ? "用户" : "项目"} · ${esc(m.title)}</h4><div>${esc(m.summary)}</div></div>`).join("")
      : '<p class="muted">本轮暂无长期记忆命中。</p>';
    renderMemoryInspector();
  }

  function renderMemoryInspector() {
    const mem = state.foldedMemory;
    const body = $("#memory-body");
    if (!mem) {
      $("#memory-source-badge").textContent = "—";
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
      const actions = (wm.next_actions || []).map((a) => `<li>${esc(typeof a === "string" ? a : a.description)}</li>`).join("");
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

  function setPreferences(values = {}) {
    const form = $("#preferences-form");
    for (const key of ["platform", "price_range", "priorities"]) {
      form.elements.namedItem(key).value = values[key] || "";
    }
  }

  let catalog;
  async function loadCatalog() {
    if (!catalog) {
      const response = await fetch("./ecommerce-data.json");
      if (!response.ok) throw new Error("演示商品目录加载失败。");
      catalog = await response.json();
    }
    return catalog;
  }

  function reportHtml(text) {
    const rows = text.split("\n");
    const html = [];
    for (let i = 0; i < rows.length; i += 1) {
      const line = rows[i].trim();
      if (!line) continue;
      if (/^\|.+\|$/.test(line)) {
        const table = [];
        while (i < rows.length && /^\|.+\|$/.test(rows[i].trim())) {
          const cells = rows[i].trim().slice(1, -1).split("|").map((cell) => cell.trim());
          if (!cells.every((cell) => /^:?-+:?$/.test(cell))) table.push(cells);
          i += 1;
        }
        i -= 1;
        const markup = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${esc(cell)}</${tag}>`).join("")}</tr>`;
        if (table.length) html.push(`<div class="table-wrap"><table class="data-table"><thead>${markup(table[0], "th")}</thead><tbody>${table.slice(1).map((cells) => markup(cells, "td")).join("")}</tbody></table></div>`);
      } else if (/^#{1,6} /.test(line)) {
        html.push(`<h3>${esc(line.replace(/^#+ /, ""))}</h3>`);
      } else {
        html.push(`<p>${esc(line).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")}</p>`);
      }
    }
    return html.join("");
  }

  function setBusy(value) {
    state.busy = value;
    for (const button of $$(".scenario-card, #catalog-search button, #btn-send, #toggle-demo-btn, #reset-session-btn, #btn-trigger-fold, #permission-switch button, #run-eval-btn")) {
      button.disabled = value;
    }
    for (const button of $$("[data-open-skill]")) button.disabled = value;
    renderSelectedSource();
  }

  async function playScenario(scenarioId) {
    const sc = DEMO.scenarios.find((s) => s.id === scenarioId);
    if (!sc || state.busy) return;
    if (state.mode === "live") {
      const prompt = scenarioId === "fold"
        ? "请用当前数据源调研家用咖啡机。按店铺实际币种和价格分档，列出商品链接和库存状态，检查代表商品的 1–2 星公开评论并形成选品报告。缺失字段留空。"
        : sc.prompt;
      await handleSend(prompt);
      return;
    }
    setBusy(true);
    try {
    const data = await loadCatalog();
    if (scenarioId !== "fold" && !state.demo.report) {
      toast("请先运行家用咖啡机全链路选品。");
      return;
    }
    const played = DEMO.run(scenarioId, data, state.demo);
    appendTraceHtml(`<div class="msg-user">${esc(sc.prompt)}</div>`);

    for (const step of played.steps) {
      await new Promise((r) => setTimeout(r, 180));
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
              <span>合成回放</span>
            </div>
            <div class="msg-assistant-body report-markdown">${reportHtml(step.text)}</div>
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
            <button class="btn btn-ghost btn-xs" data-open-skill="${esc(step.skill)}" disabled>查看 Diff</button>
          </div>
        `);
      }
    }

    state.runtime.last_retrieved_skills = [{ name: played.skill, used: true }];
    state.memoryHits = played.memory;
    state.demo.memoryHits = played.memory;
    if (played.folded) {
      state.demo.folded = played.folded;
      state.foldedMemory = played.folded;
      state.runtime.fold_count += 1;
      state.runtime.context_utilization = .24;
    }
    if (played.report) state.lastReport = played.report;
    state.demo.runtime = structuredClone(state.runtime);
    if (state.demo.evolved && state.skills[0].version !== DEMO.evolved.version) {
      state.skills[0] = structuredClone(DEMO.evolved);
      if (state.demo.evaluation) state.skills[0].eval = state.demo.evaluation;
    }
    renderRuntimePanels();
    renderSkillLab();
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSend(message) {
    if (!message.trim() || state.busy) return;
    if (state.mode === "demo") {
      if (/以后|每次|重点关注|必须/.test(message) && /差评|低星/.test(message)) return playScenario("evolve");
      if (/listing|五点|商品标题/i.test(message)) return playScenario("listing");
      if (/咖啡机|espresso/i.test(message)) return playScenario("fold");
      appendTraceHtml(`<div class="msg-user">${esc(message)}</div>`);
      appendTraceHtml(`
        <div class="msg-assistant">
          <div class="msg-assistant-head"><strong>EvoHarness · 免 Key Demo</strong></div>
          <div class="msg-assistant-body">当前处于免 API Key 的 <strong>Interactive Demo 模式</strong>。你刚才输入了：\n「${esc(message)}」\n\n配置项目根目录 <code>.env</code> 并运行 <code>python -m web_server</code> 即可直连真实大模型与本地工具链；也可以点击左侧 3 个剧本体验完整轨迹。</div>
        </div>
      `);
      return;
    }

    appendTraceHtml(`<div class="msg-user">${esc(message)}</div>`);
    setBusy(true);
    $("#btn-send").textContent = "执行中…";
    try {
      const res = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      for (const call of res.tool_trace || []) {
        const args = Object.values(call.args || {}).join(" · ");
        appendTraceHtml(`<div class="trace-step ${call.status === "error" ? "warn" : ""}">
          <div class="trace-step-head"><code>${esc(call.tool)}</code><span>${esc(args)}</span></div>
          <div class="muted">${call.status === "ok" ? "执行完成" : "工具返回错误"}</div></div>`);
      }
      for (const row of res.memory_updates || []) {
        appendTraceHtml(`<div class="trace-step"><strong>项目记忆已更新</strong><br>${esc(row.title)}</div>`);
      }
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
          <div class="msg-assistant-body report-markdown">${reportHtml(res.text || "(空回复)")}</div>
        </div>
      `);

      for (const ev of res.new_provenance || []) {
        if (ev.action === "add" || ev.action === "merge") {
          appendTraceHtml(`
            <div class="evolved-banner">
              <div><strong>✨ Online Skill Evolution (${esc(ev.action)})</strong> · <code>${esc(ev.skill)}</code><br><span class="muted">${esc(ev.decision?.reason || "已自动沉淀规则")}</span></div>
              <button class="btn btn-ghost btn-xs" data-open-skill="${esc(ev.skill)}">查看 Skill</button>
            </div>
          `);
        }
      }

      if (res.runtime) state.runtime = { ...state.runtime, ...res.runtime };
      state.foldedMemory = res.folded_memory;
      state.memoryHits = res.memory_hits || [];
      if (/选品建议/.test(res.text || "") || res.memory_updates?.length) state.lastReport = state.liveReport = res.text;
      renderRuntimePanels();
      if (res.evolution_pending) toast("反馈仍在评估，稍后打开技能演化页查看最新记录。");
    } catch (err) {
      toast(`执行失败：${err.message}`);
    } finally {
      setBusy(false);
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
            .map((ok) => ok === null ? "<td>—</td>" : `<td class="${ok ? "cell-pass" : "cell-fail"}">${ok ? "✓ PASS" : "✕ FAIL"}</td>`)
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
    const candPct = Math.round((cand.candidate_score ?? cand.best_candidate?.average_score ?? 0) * 100);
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
          <p class="muted">${state.mode === "demo" ? "演示评测使用合成样本，不写入正式版本。" : "此处展示评测记录中的晋升决定。"}</p>
        </div>
      </div>
    `;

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
      btn.addEventListener("click", async () => {
        state.activeTab = btn.dataset.tab;
        $$(".tab-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${state.activeTab}`));
        if (state.mode === "live" && state.activeTab === "evolution") {
          try {
            state.skills = (await api("/api/skills")).skills;
            renderSkillLab();
          } catch (err) {
            toast(err.message);
          }
        }
      });
    });

    $("#toggle-demo-btn").addEventListener("click", async () => {
      if (state.busy) return;
      $("#trace-list").replaceChildren();
      $("#welcome-banner").style.display = "";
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
    $("#catalog-search").addEventListener("submit", searchCatalog);
    $("#catalog-search").elements.platform.addEventListener("change", renderSelectedSource);

    $("#preferences-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.currentTarget));
      try {
        if (state.mode === "live") {
          await api("/api/memories/preferences", { method: "POST", body: JSON.stringify(values) });
        } else {
          state.demo.preferences = values;
        }
        toast(state.mode === "live" ? "用户级选品偏好已保存" : "已保存到本次 Demo 偏好");
      } catch (err) {
        toast(err.message);
      }
    });
    $("#export-report").addEventListener("click", () => {
      if (!state.lastReport) return;
      const url = URL.createObjectURL(new Blob([state.lastReport], { type: "text/markdown;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "evoharness-research.md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    $("#trace-list").addEventListener("click", (e) => {
      const reviewBtn = e.target.closest("[data-fetch-reviews]");
      if (reviewBtn) {
        fetchNegativeReviews(reviewBtn.dataset.fetchReviews);
        return;
      }
      const aiBtn = e.target.closest("[data-ai-prompt]");
      if (aiBtn) {
        handleSend(aiBtn.dataset.aiPrompt);
        return;
      }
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
      if (!msg || state.busy) return;
      input.value = "";
      handleSend(msg);
    });

    $("#chat-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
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
          state.foldedMemory = null;
          state.memoryHits = [];
          state.lastReport = state.liveReport = "";
          renderRuntimePanels();
        } catch (err) {
          toast(err.message);
        }
      } else {
        state.demo = { report: "", evolved: false, preferences: state.demo.preferences };
        await switchMode("demo");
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
          const data = await loadCatalog();
          state.demo.evaluation = DEMO.evaluate(data, DEMO.reportFor(data));
          state.skills[0].eval = state.demo.evaluation;
          state.selectedSkillName = "product-research";
          renderSkillLab();
          toast("已完成合成回放的规则评测与候选对比");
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
