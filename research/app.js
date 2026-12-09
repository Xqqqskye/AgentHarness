"use strict";

const storageKey = "bear-research-v1";
const $ = (id) => document.getElementById(id);
const lines = (value) => [...new Set(value.split("\n").map((line) => line.trim()).filter(Boolean))];
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const id = () => crypto.randomUUID();
const emptyDecision = () => ({ choice: "", rationale: "", unknowns: "", confirmed: false });
const announce = (message) => { $("notice").textContent = message; };
let tab = "brief";
let aiAvailable = false;
const analyzing = new Set();

function makeProject(question, rules = []) {
  return { id: id(), question, context: "", options: [], criteria: [], checks: [],
    rules: rules.map(({ id, text }) => ({ id, text })), sources: [], findings: [], comparison: [],
    review: null, decision: emptyDecision() };
}

function initialState() {
  const demo = makeProject("示例：小团队服务该用哪种数据库？");
  demo.context = "演示场景：两人维护的内部工具，初期单机部署。以下资料为演示假设，不代表实际测试结果。";
  demo.options = ["SQLite", "PostgreSQL"];
  demo.criteria = ["部署维护", "并发写入", "备份恢复"];
  const source = { id: id(), title: "示例：项目部署约束", url: "",
    text: "第一版只部署一个应用实例。团队需要能在演练环境恢复数据库，但目前尚未进行恢复演练。" };
  demo.sources.push(source);
  demo.findings.push({ source_id: source.id, claim: "第一版以单实例部署为前提。", quote: "第一版只部署一个应用实例。" });
  demo.decision.unknowns = "分别验证备份恢复用时，再作最终决定。";
  return { projects: [demo], active: demo.id, rules: [] };
}

let state;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  state = saved?.projects?.length && Array.isArray(saved.rules) ? saved : initialState();
} catch {
  state = initialState();
}
const current = () => state.projects.find((p) => p.id === state.active) || state.projects[0];

function save(message = "") {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    if (message) announce(message);
  } catch {
    announce("浏览器存储不可用或容量已满。请导出当前记录。");
  }
}

function field(form, name) {
  return form.elements.namedItem(name);
}

function option(value, label) {
  const node = element("option", label);
  node.value = value;
  return node;
}

function renderProjects() {
  $("projects").replaceChildren(...state.projects.map((project) => {
    const button = element("button", project.question, "project");
    button.type = "button";
    button.setAttribute("aria-current", String(project.id === current().id));
    button.addEventListener("click", () => {
      state.active = project.id;
      tab = "brief";
      save();
      render();
    });
    return button;
  }));
  $("rule-count").textContent = String(state.rules.filter((rule) => rule.active).length);
  $("rules").replaceChildren(...state.rules.map((rule) => {
    const label = element("label");
    const box = element("input");
    box.type = "checkbox";
    box.checked = rule.active;
    box.addEventListener("change", () => {
      rule.active = box.checked;
      save("团队规则已更新。");
      $("rule-count").textContent = String(state.rules.filter((item) => item.active).length);
    });
    label.append(box, element("span", rule.text));
    const li = element("li");
    li.append(label);
    return li;
  }));
  if (!state.rules.length) $("rules").append(element("li", "还没有团队规则。"));
}

function renderPlan(project) {
  const form = $("brief-form");
  field(form, "question").value = project.question;
  field(form, "context").value = project.context;
  field(form, "options").value = project.options.join("\n");
  field(form, "criteria").value = project.criteria.join("\n");
  const items = [
    ...project.criteria.map((text) => ({ key: `criterion:${text}`, text })),
    ...project.rules.map((rule) => ({ key: `rule:${rule.id}`, text: rule.text }))
  ];
  $("checklist").replaceChildren(...items.map(({ key, text }) => {
    const label = element("label");
    const box = element("input");
    box.type = "checkbox";
    box.checked = project.checks.includes(key);
    box.addEventListener("change", () => {
      project.checks = box.checked ? [...project.checks, key] : project.checks.filter((item) => item !== key);
      save("评审清单已保存。");
    });
    label.append(box, element("span", text));
    return label;
  }));
  if (!items.length) $("checklist").append(element("p", "保存评价维度后会生成检查项。", "muted"));
}

function publicUrl(value) {
  if (!value) return "";
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("请填写不带登录凭据的 HTTP 或 HTTPS 链接。");
  }
  return url.href;
}

function renderEvidence(project) {
  $("analyze").hidden = !aiAvailable;
  $("analyze").disabled = analyzing.has(project.id) || project.sources.length === 0;
  $("analyze").textContent = analyzing.has(project.id) ? "正在分析…" : "AI 分析资料";
  $("ai-note").textContent = aiAvailable
    ? "AI 分析会将当前项目、规则和来源正文发送给本地配置的模型服务。"
    : "可手动核对资料和录入证据。配置本地模型服务后可生成分析草案。";
  $("sources").replaceChildren(...project.sources.map((source) => {
    const row = element("details", undefined, "entry");
    row.id = `source-${source.id}`;
    row.append(element("summary", source.title));
    if (source.url) {
      const link = element("a", "打开来源链接");
      link.href = publicUrl(source.url);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row.append(link);
    }
    row.append(element("p", source.text));
    return row;
  }));
  if (!project.sources.length) $("sources").append(element("p", "还没有来源。请先添加资料原文。", "muted"));
  field($("finding-form"), "source_id").replaceChildren(...project.sources.map((source) => option(source.id, source.title)));
  $("finding-details").hidden = !project.sources.length;
  $("findings").replaceChildren(...project.findings.map((finding) => {
    const row = element("article", undefined, "entry");
    const source = project.sources.find((item) => item.id === finding.source_id);
    row.append(element("strong", finding.claim), element("blockquote", finding.quote));
    if (source) {
      const link = element("a", source.title);
      link.href = `#source-${source.id}`;
      link.addEventListener("click", () => {
        document.getElementById(`source-${source.id}`).open = true;
      });
      row.append(link);
    }
    return row;
  }));
  if (!project.findings.length) $("findings").append(element("p", "待添加能支持结论的原文片段。", "muted"));
}

function renderReview(project) {
  $("review-output").replaceChildren();
  if (project.review) {
    $("review-output").append(element("h3", "AI 分析草案"));
    if (project.review.recommendation) $("review-output").append(element("p", project.review.recommendation));
    const list = element("ul");
    project.review.unknowns.forEach((item) => list.append(element("li", item)));
    $("review-output").append(list);
  }
}

function renderDecision(project) {
  const comparison = $("comparison");
  comparison.replaceChildren();
  for (const [optionIndex, name] of project.options.entries()) {
    const group = element("fieldset", undefined, "comparison-option");
    const grid = element("div", undefined, "comparison-grid");
    group.append(element("legend", name), grid);
    for (const [criterionIndex, criterion] of project.criteria.entries()) {
      const label = element("label", criterion);
      const input = element("textarea");
      input.name = `comparison-${optionIndex}-${criterionIndex}`;
      input.maxLength = 600;
      input.rows = 2;
      input.placeholder = "待验证";
      input.value = (project.comparison || []).find((row) => row.option === name && row.criterion === criterion)?.note || "";
      label.append(input);
      grid.append(label);
    }
    comparison.append(group);
  }
  if (!project.options.length) comparison.append(element("p", "请先保存候选方案和评价维度。", "muted"));
  $("comparison-form").querySelector("button").disabled = !project.options.length;
  const form = $("decision-form");
  const choice = field(form, "choice");
  choice.replaceChildren(option("", "请选择"), ...project.options.map((item) => option(item, item)));
  choice.value = project.decision.choice;
  field(form, "rationale").value = project.decision.rationale;
  field(form, "unknowns").value = project.decision.unknowns;
  renderReview(project);
}

function showTab(next) {
  tab = next;
  for (const button of document.querySelectorAll("[data-tab]")) {
    $(button.dataset.tab).hidden = button.dataset.tab !== tab;
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function render() {
  const project = current();
  document.querySelector(".workspace").hidden = false;
  $("project-title").textContent = project.question;
  $("project-status").textContent = project.decision.confirmed ? "已确认" : "评审草稿";
  renderProjects();
  renderPlan(project);
  renderEvidence(project);
  renderDecision(project);
  showTab(tab);
}

function revise(project) {
  project.decision.confirmed = false;
  project.review = null;
  $("project-status").textContent = "评审草稿";
}

function bindForm(formId, handler) {
  $(formId).addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      handler(new FormData(event.currentTarget), event);
    } catch (error) {
      announce(error.message);
    }
  });
}

$("new-project").addEventListener("click", () => {
  const project = makeProject("未命名选型", state.rules.filter((rule) => rule.active));
  state.projects.unshift(project);
  state.active = project.id;
  tab = "brief";
  save("已创建研究项目。");
  render();
  field($("brief-form"), "question").select();
});
for (const button of document.querySelectorAll("[data-tab]")) {
  button.addEventListener("click", () => showTab(button.dataset.tab));
}

bindForm("brief-form", (data) => {
  const project = current();
  const question = data.get("question").trim();
  const options = lines(data.get("options"));
  const criteria = lines(data.get("criteria"));
  if (!question || options.length < 2 || !criteria.length) throw new Error("请填写研究问题、至少两个候选方案和一个评价维度。");
  if (options.length > 8 || criteria.length > 12) throw new Error("每个项目最多填写八个方案和十二个评价维度。");
  Object.assign(project, { question, options, criteria, context: data.get("context").trim() });
  project.comparison = (project.comparison || []).filter((row) => options.includes(row.option) && criteria.includes(row.criterion));
  project.checks = project.checks.filter((key) => key.startsWith("rule:") || criteria.some((item) => key === `criterion:${item}`));
  if (!options.includes(project.decision.choice)) project.decision.choice = "";
  revise(project);
  save("研究计划已保存。");
  render();
});

bindForm("source-form", (data, event) => {
  const project = current();
  const title = data.get("title").trim();
  const url = publicUrl(data.get("url").trim());
  const text = data.get("text").trim();
  if (project.sources.length >= 12) throw new Error("每个项目最多添加 12 份来源。");
  if (!title || !text) throw new Error("请填写来源标题和正文。");
  project.sources.push({ id: id(), title, url, text });
  revise(project);
  save("来源已保存。");
  renderEvidence(project);
  renderDecision(project);
  event.currentTarget.reset();
  $("source-details").open = false;
});

bindForm("finding-form", (data, event) => {
  const project = current();
  const source = project.sources.find((item) => item.id === data.get("source_id"));
  const quote = data.get("quote").trim();
  const claim = data.get("claim").trim();
  if (!claim || !quote || !source?.text.includes(quote)) throw new Error("请输入结论并从所选来源复制一段连续原文。");
  if (project.findings.some((item) => item.source_id === source.id && item.quote === quote && item.claim === claim)) {
    throw new Error("这条证据已经存在。");
  }
  project.findings.push({ source_id: source.id, quote, claim });
  revise(project);
  save("证据已保存。");
  renderEvidence(project);
  renderDecision(project);
  event.currentTarget.reset();
  $("finding-details").open = false;
});

bindForm("comparison-form", (data) => {
  const project = current();
  project.comparison = project.options.flatMap((name, optionIndex) =>
    project.criteria.map((criterion, criterionIndex) => ({
      option: name,
      criterion,
      note: data.get(`comparison-${optionIndex}-${criterionIndex}`).trim()
    })).filter((row) => row.note)
  );
  project.decision.confirmed = false;
  $("project-status").textContent = "评审草稿";
  save("方案对比已保存。");
});

bindForm("decision-form", (data, event) => {
  const project = current();
  const confirmed = event.submitter?.value === "yes";
  const choice = data.get("choice");
  const rationale = data.get("rationale").trim();
  const unknowns = data.get("unknowns").trim();
  if (confirmed && (!project.options.includes(choice) || !rationale || !project.findings.length)) {
    throw new Error("确认前请选定方案、写明理由，并至少记录一条可核对证据。");
  }
  project.decision = { choice, rationale, unknowns, confirmed };
  $("project-status").textContent = confirmed ? "已确认" : "评审草稿";
  save(confirmed ? "已确认并保存决定。" : "决策草稿已保存。");
});

bindForm("rule-form", (data, event) => {
  const text = data.get("rule").trim();
  if (!text) throw new Error("请输入一条可复用的检查项。");
  const existing = state.rules.find((rule) => rule.text === text);
  if (existing) existing.active = true;
  else state.rules.push({ id: id(), text, active: true });
  save("团队规则已启用，下次新建项目时会带入。");
  renderProjects();
  $("rules-panel").open = true;
  event.currentTarget.reset();
});

$("export").addEventListener("click", () => {
  const p = current();
  const form = $("decision-form");
  const choice = field(form, "choice").value;
  const rationale = field(form, "rationale").value.trim();
  const unknowns = field(form, "unknowns").value.trim();
  const unchanged = ["choice", "rationale", "unknowns"].every((key) => field(form, key).value.trim() === p.decision[key]);
  const checklist = [
    ...p.criteria.map((text) => ({ key: `criterion:${text}`, text })),
    ...p.rules.map((rule) => ({ key: `rule:${rule.id}`, text: rule.text }))
  ];
  const output = [
    `# ${p.question}`, "", `状态：${unchanged && p.decision.confirmed ? "已确认" : "草稿"}`, "",
    "## 背景和约束", p.context || "待补充", "", "## 候选方案", ...p.options.map((item) => `- ${item}`), "",
    "## 评审清单", ...checklist.map(({ key, text }) => `- [${p.checks.includes(key) ? "x" : " "}] ${text}`), "",
    "## 方案对比", ...p.options.flatMap((name) => [
      `### ${name}`,
      ...p.criteria.map((criterion) => {
        const note = (p.comparison || []).find((row) => row.option === name && row.criterion === criterion)?.note;
        return `- ${criterion}：${note || "待验证"}`;
      }), ""
    ]),
    "## 证据", ...p.findings.flatMap((item) => {
      const source = p.sources.find((s) => s.id === item.source_id);
      return [`- ${item.claim}（${source.title}${source.url ? ` · ${source.url}` : ""}）`, ...item.quote.split("\n").map((part) => `  > ${part}`), ""];
    }),
    "## 决定与理由", choice || "待选择", rationale || "待补充", "", "## 待验证事项", unknowns || "暂无记录", ""
  ].join("\n");
  const href = URL.createObjectURL(new Blob([output], { type: "text/markdown;charset=utf-8" }));
  const link = element("a");
  link.href = href;
  link.download = "bear-research-decision.md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
});

$("analyze").addEventListener("click", async () => {
  const project = current();
  if (!aiAvailable || analyzing.has(project.id) || !project.sources.length) return;
  const snapshot = JSON.stringify(project);
  analyzing.add(project.id);
  $("analyze").disabled = true;
  $("analyze").textContent = "正在分析…";
  try {
    const response = await fetch("./api/analyze", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: snapshot
    });
    const review = await response.json();
    if (!response.ok) throw new Error(review.error || "AI 分析失败。");
    if (JSON.stringify(project) !== snapshot) throw new Error("分析期间项目已修改，请用最新资料重新分析。");
    const added = review.findings.filter((finding) => !project.findings.some((item) =>
      item.claim === finding.claim && item.quote === finding.quote && item.source_id === finding.source_id));
    if (added.length) project.decision.confirmed = false;
    project.findings.push(...added);
    project.review = review;
    save(`分析完成，新增 ${added.length} 条带原文的证据。请核对原文是否支持结论。`);
    if (current() === project) {
      $("project-status").textContent = project.decision.confirmed ? "已确认" : "评审草稿";
      renderReview(project);
    }
  } catch (error) {
    announce(error.message);
  } finally {
    analyzing.delete(project.id);
    renderEvidence(current());
  }
});

render();
if (["127.0.0.1", "localhost"].includes(location.hostname)) {
  fetch("./api/status").then((response) => response.ok ? response.json() : null).then((status) => {
    aiAvailable = status?.ai === true;
    if (aiAvailable) $("mode").textContent = "本地 AI 已连接";
    renderEvidence(current());
  }).catch(() => {});
}
