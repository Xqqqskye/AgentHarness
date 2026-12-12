(() => {
  "use strict";
  const feedback = "以后选品要重点关注 1-2 星差评，提炼高频痛点作为差异化卖点，区分投诉与已证实的退货原因。";
  const researchPrompt = "调研家用咖啡机，比较入门、中端、高端三档，给出带证据的选品建议。";
  const research = {
    name: "product-research", version: "0.1.0",
    description: "按品类检索商品，核对规格、价格与评论，输出五段选品报告。",
    instructions: "1. 核对来源、币种和价格带。\n2. 检索 Top10 并提取商品规格。\n3. 按价格段整理核心卖点。\n4. 归纳竞品差异并提出验证计划。\n5. 保存标有来源的选品报告。",
    usage: {}, provenance: { sources: [] }, eval: { status: "unobserved" }
  };
  const evolved = {
    ...research, version: "0.1.1",
    instructions: research.instructions.replace("4. 归纳竞品差异并提出验证计划。",
      "4. 必须调用差评工具检查 1-2 星评论，按痛点聚类并引用商品编号与原文。区分投诉与已证实的退货原因。"),
    diff: { from_version: "0.1.0", to_version: "0.1.1", lines: [
      { type: "ctx", text: "3. 按价格段整理核心卖点。" },
      { type: "del", text: "4. 归纳竞品差异并提出验证计划。" },
      { type: "add", text: "4. 必须检查 1-2 星差评，归类痛点并保留编号与原文。" },
      { type: "add", text: "   区分投诉与已证实的退货原因，给出验证计划。" },
      { type: "ctx", text: "5. 保存标有来源的选品报告。" }
    ] },
    provenance: { sources: [{ action: "merge", time: "合成剧本", messages: [
      { role: "user", content: researchPrompt },
      { role: "assistant", content: "已整理三档卖点和选品建议。低星评论可用于进一步验证。" },
      { role: "user", content: feedback }
    ], decision: { reason: "将可复用要求合并到现有选品 Skill" } }] },
    eval: { status: "incubating" }
  };
  const listing = {
    name: "listing-writer", version: "0.1.0", description: "用项目调研结论写标题和五点描述。",
    instructions: "召回项目结论。区分已核验规格与机会假设。按标题、五点描述、差异化卖点输出商品文案草稿。",
    usage: {}, eval: { status: "unobserved" }
  };
  const trace = (tool, args, detail) => ({ kind: "trace", tool, args, detail });
  const answer = (text) => ({ kind: "assistant", text });
  const preference = { scope: "user", title: "示例选品偏好", summary: "优先评估 ¥800–1500，关注连续出杯、维护与新手操作。" };
  const runtime = { session_id: "ecommerce-demo", model: "预设回放", provider: "合成数据", permission_mode: "acceptEdits",
    tokens: { input: 0, output: 0 }, effective_window: 108000, last_retrieved_skills: [], fold_count: 0 };
  const scenarios = [
    { id: "fold", title: "家用咖啡机全链路选品", badge: "报告", desc: "查看三档 10 款样品、差评证据与机会。", prompt: researchPrompt },
    { id: "evolve", title: "差评反馈触发 Skill 自进化", badge: "规则", desc: "把低星评论纳入下一次选品，并检查版本 Diff。", prompt: feedback },
    { id: "listing", title: "基于 Memory 结论撰写 Listing", badge: "文案", desc: "引用上一步结论，生成商品标题和五点草稿。",
      prompt: "根据已保存的家用咖啡机调研，给中端产品写 Listing 标题和五点描述。" }
  ];

  function reportFor(catalog, improved = false) {
    const rows = [...catalog.products].sort((a, b) => b.monthly_sales - a.monthly_sales);
    const pains = {};
    rows.forEach((row) => row.reviews.forEach(([stars, , pain]) => {
      if (stars <= 2) pains[pain] = (pains[pain] || 0) + 1;
    }));
    const frequency = Object.entries(pains).sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name} ${count} 条`).join("、");
    const quotes = (improved ? rows : [rows[0], rows[4], rows[7]]).map((row) => {
      const [stars, quote, pain] = row.reviews[0];
      return `- ${row.id} · ${stars} 星 · ${pain}：「${quote}」`;
    });
    return [
      "## 1. 市场概况", "合成演示样本，非平台实况。覆盖入门 ¥300–600、中端 ¥800–1500、高端 ¥2000+，含 10 款商品。",
      "## 2. 热销品 Top10 概览表", "| 样本 | 品牌 / 商品 | 价格 | 评分 | 月销示例 |", "|---|---|---:|---:|---:|",
      ...rows.map((row) => `| ${row.id} | ${row.brand} ${row.title} | ¥${row.price} | ${row.rating} | ${row.monthly_sales} |`),
      "## 3. 核心卖点矩阵",
      "| 价格段 | 常见配置 | 对比重点 |", "|---|---|---|",
      "| 入门 | 紧凑机身、51 mm 滤杯 | 操作指引与补水 |",
      "| 中端 | 54 mm 滤杯、定量或 PID | 连续出杯与维护 |",
      "| 高端 | 双锅炉、58 mm 滤杯 | 台面空间、配件和除垢 |",
      "## 4. 竞争差异与机会空间", `示例低星样本分类：${frequency}。投诉样本没有可核验的退货率。`, ...quotes,
      "## 5. 选品建议", "优先测试 ¥800–1500 的易清洁机型。先验证连续制作两杯时的温度、清洁耗时及补水步骤，再确定主卖点。"
    ].join("\n");
  }

  function run(id, catalog, state) {
    if (id === "fold") {
      const text = reportFor(catalog, state.evolved);
      const custom = Object.values(state.preferences || {}).filter((value) => value.trim());
      const recalled = custom.length ? { ...preference, title: "本次 Demo 选品偏好", summary: custom.join(" · ") } : preference;
      state.report = text;
      return {
        steps: [trace("skill", "product-research", "加载五段选品方法。"),
          trace("memory.recall", "user", recalled.summary),
          trace("search_category_products", "咖啡机 · Top10", "从内置数据加载 10 款商品。"),
          trace("get_product_detail", "ESP-01–ESP-10", "核查规格、价格与核心卖点。"),
          trace("get_negative_reviews", state.evolved ? "十款商品 · 1–2 星" : "三档代表商品 · 1–2 星", "提取样本原文与痛点类别。"),
          trace("agent", "入门 / 中端 / 高端", "分别整理卖点、痛点与需要验证的假设。"),
          { kind: "fold", trigger: "预设回放", summary: "保留各价位段证据及待验证事项。", before_pct: 73, after_pct: 24 },
          trace("save_research_brief", "project", "在当前浏览器 Demo 中保存报告。"),
          answer(text)],
        memory: [recalled], skill: "product-research", report: text,
        folded: { trigger: "预设回放", episode_memory: { task_description: researchPrompt,
          key_events: [{ step: 1, description: "整理三档市场样本", outcome: "十款合成竞品及低星评论" }], current_progress: "报告已保存到 Demo 项目记忆" },
          working_memory: { immediate_goal: "验证中端机清洁耗时与连续出杯", current_challenges: "缺少真实销量和退货证据",
            next_actions: ["核验实测，再确认 Listing 卖点"] },
          tool_memory: { tools_used: [{ tool_name: "get_negative_reviews", experience: "用商品编号和星级定位示例原文" }],
            derived_rules: ["合成来源必须明确标注"] } }
      };
    }
    if (id === "evolve") {
      state.evolved = true;
      return { steps: [
        trace("pending_window", "上一轮调研 + 用户反馈", "保留最近任务和可复用要求。"),
        trace("extractor", "低星差评", "抽取需针对同类选品重复执行的规则。"),
        trace("maintainer", "merge", "将规则合并进现有 product-research。"),
        { kind: "evolved", action: "merge", skill: research.name, version_before: research.version, version_after: evolved.version,
          reason: "再次运行选品时检查十款商品的低星样本。" },
        answer("已在本次 Demo 中启用新规则。可查看 Diff，或再运行一次全链路选品。")
      ], memory: [], skill: "product-research" };
    }
    return { steps: [
      trace("skill", "listing-writer", "加载标题、五点描述及事实校验规则。"),
      trace("memory.recall", "project", "已召回家用咖啡机示例结论。"),
      answer([
        "## Listing 文案草稿 · 中端家用咖啡机", "以下为产品概念文案，实际规格与性能需确认。",
        "**标题**　家用半自动意式咖啡机｜面向日常浓缩与奶咖制作",
        "1. 日常浓缩：按单杯或双杯需求准备咖啡。", "2. 奶咖制作：以蒸汽功能为方向，待确认奶泡表现。",
        "3. 易维护：优先验证滴水盘和蒸汽头的拆洗流程。", "4. 方便补水：核对水箱位置与台面摆放空间。",
        "5. 新手操作：规划清晰的预热、出杯和维护指引。",
        "**差异化卖点**　聚焦好清洁、易操作和连续出杯，上市前提供实测依据。"
      ].join("\n"))
    ], memory: [{ scope: "project", title: "家用咖啡机选品报告", summary: "¥800–1500，优先验证连续出杯与清洗。" }], skill: "listing-writer" };
  }

  function evaluate(catalog, activeReport) {
    const candidate = reportFor(catalog, true);
    const samples = [new Set(["ESP-01", "ESP-05", "ESP-08"]), new Set(["ESP-02", "ESP-06", "ESP-09"]), new Set(["ESP-04", "ESP-07", "ESP-10"])];
    const rules = [
      { label: "五段报告", kind: "程序" }, { label: "保留合成标记", kind: "程序" },
      { label: "引用该组低星样本", kind: "程序" }
    ];
    const measure = (report) => samples.map((ids, index) => ({
      sample_id: `RP-0${index + 1}`, title: [...ids].join(" / "),
      results: [Array.from(report.matchAll(/^## [1-5]\./gm)).length === 5, report.includes("合成"),
        [...ids].every((id) => report.includes(`- ${id} ·`))]
    }));
    const active = measure(activeReport);
    const next = measure(candidate);
    const score = (rows) => rows.flatMap((row) => row.results).filter(Boolean).length / (samples.length * rules.length);
    return { status: "healthy", rules, replay_matrix: next,
      candidate_eval: { active_score: score(active), candidate_score: score(next),
        best_candidate: { variant_id: "product-research-0.1.1", summary: "候选回放覆盖全部十款的低星证据。" } },
      promotion: { status: score(next) > score(active) ? "可提议晋升" : "无需晋升",
        reason: "基于内置合成样本运行的规则对比，仅演示晋升判断。没有修改本地 Skill 文件。" }
    };
  }

  window.EVO_ECOMMERCE = { scenarios, skills: [research, listing], runtime, evolved, run, evaluate, reportFor };
})();
