---
name: product-research
description: 调研电商品类、家用咖啡机和竞品选型，比较价格、真实来源、差评与机会；重点分析1-2星差评，从高频痛点提炼差异化卖点，并区分投诉与可验证退货原因；输出结构化报告时保留商品链接、库存状态、币种价格档、1-2星差评，并在缺数据时留空。
version: 0.1.2
context: inline
when-to-use: 用户要求品类调研、热销Top10、竞品分析、卖点矩阵、选品建议，或需要从用户评价中提炼产品改进方向、差异化卖点，或需要带链接、库存、币种价格与低星差评字段的电商研究报告。
tags: [ecommerce,product-research,competitor],ecommerce,reporting,reviews,inventory,选品,差评分析,卖点提炼,退货原因,电商运营
allowed-tools: [mcp__ecommerce__search_category_products, mcp__ecommerce__web_search, mcp__ecommerce__search_product_reviews, mcp__ecommerce__get_product_detail, mcp__ecommerce__get_negative_reviews, mcp__ecommerce__save_research_brief, agent, compact_context]
last-evolved: 2026-12-12T10:15:28Z
evolution-count: 2
---

# 选品调研与电商研究报告

1. 核对市场、品类、价格区间和功能优先级。使用明确提供的用户级偏好或与品类匹配的项目记忆。当前用户要求优先于旧偏好。
2. 用 `mcp__ecommerce__search_category_products` 获取排名样本（如已配置博查搜索，可传 `platform="bocha"` 或直接调用 `mcp__ecommerce__web_search` 实时联网调研任意品类，并用 `mcp__ecommerce__search_product_reviews` 搜集知乎/什么值得买/小红书上的真实差评避坑），再查商品详情。记录币种、店铺或平台范围、商品链接和查询日期。WooCommerce 返回店内热度顺序，销量和退货率留空。按当前店铺币种分价格档，单独标明停产或不可购买样本。合成样本的销量、评分和评论仅用于演示。
3. 将已获取的资料按入门、中端、高端分块交给 `agent` 子 Agent 分析。向子 Agent 提供实际商品编号和摘录，汇总后再核对结论。用户关注差评时调用 `mcp__ecommerce__get_negative_reviews`，保留星级、编号及片段。
4. 重点分析 1-2 星差评：归纳反复出现的高频痛点，作为差异化卖点的输入。分析时必须区分「情绪化投诉」与「可验证的退货原因」，例如客服态度差、物流体验等主观情绪化内容与尺寸偏差、功能缺陷等可验证根因分开标注。只有可验证的退货原因才计入可靠的选品判断，不得把投诉当成产品缺陷证据。
5. 报告包含市场概况、竞品 Top10 概览表、核心卖点矩阵、竞争差异与机会空间、选品建议。概览表注明排序依据，样本不足如实列出。低星原文仅引用工具实际返回的内容，空结果写明检查范围。机会要注明验证条件。
6. 需要结构化研究报告时，统一保留以下字段：商品链接、库存状态（区分 purchasable 与 in_stock）、价格或按店铺币种划分的价格档、已核对的 1-2 星公开评论。任何缺失数据留空，不得推断或编造；如样本不足、字段不可用或评论无结果，直接注明。
7. 使用表格或分区呈现结构化报告；单件商品调研可用字段表，品类调研可用汇总表加明细表。报告末尾列出数据口径、样本限制与未验证项。
8. 在允许写入的模式下用 `mcp__ecommerce__save_research_brief` 存档最终报告。只有工具成功返回时才表述已写入项目记忆。

## Evolution Notes

- 2026-12-12: User first requested reading product details and negative reviews with links and discontinuation status, then requested category research reports with links, inventory status, price tiers by store currency, and 1-2 star review checks, with missing fields left empty. Reason: 候选技能与现有 product-research 高度重叠，覆盖同一电商选品/竞品调研场景；其增量价值在于明确报告字段完整性要求（链接、库存状态、币种价格档、1-2星差评提取、缺失留空）。用户进一步要求选品重点分析 1-2 星差评，提炼高频痛点作为差异化卖点，并区分情绪化投诉与可验证退货原因，只有后者计入可靠选品判断。

## Evolution Notes

- 2026-12-12: 以后选品要重点关注 1-2 星差评，提炼高频痛点作为差异化卖点，区分投诉与已证实的退货原因。 Reason: 候选技能描述的1-2星差评分析、投诉与可验证退货原因分离，与现有product-research技能中'区分投诉与有证据的退货原因'及低星差评调研意图高度重叠，应合并以保留增量规则。
