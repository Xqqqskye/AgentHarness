"""Read-only catalog tools and a scoped Markdown writer over stdio JSON-RPC."""

from __future__ import annotations

import json
import os
import re
import sys
import uuid
from pathlib import Path

if __package__:
    from .bocha_search import BochaCatalog
    from .marketplace_catalog import MARKETPLACES, PLATFORM_ALIASES
    from .woo_catalog import COFFEE_ALIASES, DEFAULT_STORE, WooCatalog, price_bounds
else:
    from bocha_search import BochaCatalog
    from marketplace_catalog import MARKETPLACES, PLATFORM_ALIASES
    from woo_catalog import COFFEE_ALIASES, DEFAULT_STORE, WooCatalog, price_bounds

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / ".evo" / "research"
SUPPORTED_PROTOCOLS = {"2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"}


class JsonCatalog:
    def __init__(self, path: Path):
        self.path = path

    def catalog(self, category: str | None = None, platform: str = "amazon") -> dict:
        catalog = json.loads(self.path.read_text(encoding="utf-8"))
        if category is None:
            return catalog
        if catalog["source"] == "synthetic-demo":
            matches = category.strip().casefold() in COFFEE_ALIASES
        else:
            matches = catalog["category"].casefold() == category.strip().casefold() and (
                not platform or catalog["platform"].casefold() == platform.strip().casefold()
            )
        if not matches:
            raise ValueError("当前数据源不包含该品类或平台")
        return catalog


def provider() -> JsonCatalog | WooCatalog:
    dataset = os.environ.get("EVO_ECOMMERCE_CATALOG")
    if dataset:
        return JsonCatalog(Path(dataset))
    return WooCatalog(os.environ.get("EVO_ECOMMERCE_WOO_URL") or DEFAULT_STORE)


def catalog_status() -> dict:
    try:
        source = provider()
        if isinstance(source, WooCatalog):
            return {**source.info(), "configured": True}
        catalog = source.catalog()
        return {**_metadata(catalog), "configured": True,
                "name": "合成数据" if catalog["source"] == "synthetic-demo" else "导入商品目录"}
    except (OSError, ValueError, KeyError):
        return {"name": "数据源配置错误", "source": "unavailable"}


def marketplace_statuses() -> list[dict]:
    bocha = BochaCatalog().info()
    taobao = MARKETPLACES["taobao"]().info()
    return [bocha, taobao, {**taobao, "platform": "tmall", "name": "天猫（淘宝联盟）"},
            MARKETPLACES["jd"]().info(), MARKETPLACES["pdd"]().info()]


def _bounded_int(value, minimum: int, maximum: int, name: str) -> int:
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{name} 须为 {minimum} 到 {maximum} 的整数")
    return value


def _metadata(catalog: dict) -> dict:
    return {key: catalog[key] for key in ("source", "currency", "category", "platform", "collected_at") if key in catalog}


def search_category_products(category: str, platform: str = "", price_range: str = "", limit: int = 10, currency: str = "") -> dict:
    limit = _bounded_int(limit, 1, 25, "limit")
    selected = platform.strip().casefold()
    selected = PLATFORM_ALIASES.get(selected, selected)
    if selected in {"bocha", "博查", "博查搜索", "博查联网选品", "联网搜索"}:
        return BochaCatalog().search(category, price_range, limit, currency)
    market = MARKETPLACES.get("taobao" if selected == "tmall" else selected)
    if market:
        return market().search(category, price_range, limit, currency, tmall_only=selected == "tmall")
    source = provider()
    if isinstance(source, WooCatalog):
        return source.search(category, platform, price_range, limit, currency)
    catalog = source.catalog(category, platform)
    low, high, symbol_currency = price_bounds(price_range)
    if any(code and code != catalog["currency"] for code in (currency.strip().upper(), symbol_currency)):
        raise ValueError(f"当前商品目录使用 {catalog['currency']}，请用该币种输入价格。")
    rows = sorted(catalog["products"], key=lambda p: p["monthly_sales"], reverse=True)
    fields = ("id", "title", "brand", "price", "rating", "monthly_sales", "tags")
    return {**_metadata(catalog), "requested_platform": platform, "products": [
        {key: row[key] for key in fields} for row in rows if float(low) <= row["price"] <= float(high)
    ][:limit]}


def _product(source: JsonCatalog, product_id: str) -> tuple[dict, dict]:
    catalog = source.catalog()
    match = next((row for row in catalog["products"] if row["id"] == product_id), None)
    if match is None:
        raise ValueError("未找到商品，请先搜索品类")
    return catalog, match


def get_product_detail(product_id: str) -> dict:
    if product_id.startswith("bocha-"):
        return BochaCatalog().detail(product_id)
    market = MARKETPLACES.get(product_id.partition("-")[0])
    if market:
        return market().detail(product_id)
    source = provider()
    if isinstance(source, WooCatalog):
        return source.detail(product_id)
    catalog, product = _product(source, product_id)
    info = {key: value for key, value in product.items() if key != "reviews"}
    return {**_metadata(catalog), **info,
            "bullet_points": product.get("bullet_points", product["tags"]),
            "positive_keywords": product.get("positive_keywords", []),
            "negative_keywords": sorted({review[2] for review in product["reviews"]})}


def get_negative_reviews(product_id: str, max_stars: int = 2, limit: int = 10) -> dict:
    max_stars = _bounded_int(max_stars, 1, 2, "max_stars")
    limit = _bounded_int(limit, 1, 25, "limit")
    if product_id.startswith("bocha-"):
        return BochaCatalog().reviews_for_id(product_id, limit=limit)
    market = MARKETPLACES.get(product_id.partition("-")[0])
    if market:
        source = market()
        return {**source.info(), "product_id": product_id, "reviews": [], "status": "unsupported",
                "reason": f"{source.name}商品接口未提供竞品评论原文。"}
    source = provider()
    if isinstance(source, WooCatalog):
        return source.reviews(product_id, max_stars, limit)
    catalog, product = _product(source, product_id)
    return {**_metadata(catalog), "product_id": product_id, "reviews": [
        {"stars": stars, "quote": quote, "pain_point": pain}
        for stars, quote, pain in product["reviews"] if 1 <= stars <= max_stars
    ][:limit]}


def save_research_brief(category: str, markdown_content: str) -> dict:
    slug = re.sub(r"[^\w-]+", "-", category.strip()).strip("-_")[:55]
    if not slug or not markdown_content.strip() or len(markdown_content) > 30000:
        raise ValueError("品类和报告不能为空，报告最多 30,000 字")
    if REPORTS.resolve() != ROOT / ".evo" / "research":
        raise ValueError("报告目录必须位于工作区内")
    REPORTS.mkdir(parents=True, exist_ok=True)
    # Use a fresh path so an existing report or symlink is never overwritten.
    path = REPORTS / f"{slug}-{uuid.uuid4().hex}.md"
    with path.open("x", encoding="utf-8") as stream:
        stream.write(f"# {slug}\n\n{markdown_content.strip()}\n")
    return {"category": slug, "path": path.relative_to(ROOT).as_posix(), "memory_scope": "project"}


def web_search(query: str, freshness: str = "oneYear", limit: int = 8) -> dict:
    limit = _bounded_int(limit, 1, 20, "limit")
    return BochaCatalog().web_search(query=query, freshness=freshness, limit=limit)


def search_product_reviews(product_name: str, limit: int = 8) -> dict:
    limit = _bounded_int(limit, 1, 20, "limit")
    return BochaCatalog().search_reviews(target=product_name, limit=limit)


def _tool(handler, description: str, properties: dict, required: list[str]) -> tuple:
    return handler, {"name": handler.__name__, "description": description,
                     "inputSchema": {"type": "object", "properties": properties, "required": required, "additionalProperties": False}}


STRING = {"type": "string"}
INTEGER = {"type": "integer"}
TOOLS = dict((spec["name"], (handler, spec)) for handler, spec in (
    _tool(search_category_products, "Search products by keyword. Use platform bocha for live Bocha AI web search across any category, taobao for Taobao and Tmall, tmall for only Tmall, jd for JD, pdd for Pinduoduo, or omit for the default catalog.",
          {"category": STRING, "platform": STRING, "price_range": STRING, "limit": INTEGER, "currency": STRING}, ["category"]),
    _tool(web_search, "Run a live Chinese/global web search via Bocha AI Search API to gather real-time rankings, prices, specs, and market trends for any category.",
          {"query": STRING, "freshness": STRING, "limit": INTEGER}, ["query"]),
    _tool(search_product_reviews, "Search real buyer complaints, drawbacks, return pain points, and negative reviews on Zhihu/SMZDM/Xiaohongshu via Bocha AI Search.",
          {"product_name": STRING, "limit": INTEGER}, ["product_name"]),
    _tool(get_product_detail, "Read a product's price, available fields and source link using the ID returned by search.",
          {"product_id": STRING}, ["product_id"]),
    _tool(get_negative_reviews, "Read published one- and two-star reviews by product ID. Bocha IDs search real buyer complaints online; Taobao, JD and Pinduoduo affiliate data return status=unsupported.",
          {"product_id": STRING, "max_stars": INTEGER, "limit": INTEGER}, ["product_id"]),
    _tool(save_research_brief, "Save the finished Markdown brief in project research memory. Include source labels and uncertainty.",
          {"category": STRING, "markdown_content": STRING}, ["category", "markdown_content"]),
))


def _content(data: dict, *, error: bool = False) -> dict:
    return {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}], "isError": error}


def _response(request: dict) -> dict | None:
    method = request.get("method")
    if "id" not in request and isinstance(method, str):
        return None
    params = request.get("params", {})
    base = {"jsonrpc": "2.0", "id": request.get("id")}
    if request.get("jsonrpc") != "2.0" or not isinstance(method, str) or not isinstance(params, dict):
        return {**base, "error": {"code": -32600, "message": "Invalid Request"}}
    if method == "initialize":
        version = params.get("protocolVersion")
        result = {"protocolVersion": version if isinstance(version, str) and version in SUPPORTED_PROTOCOLS else "2024-11-05",
                  "capabilities": {"tools": {}}, "serverInfo": {"name": "evoharness-ecommerce", "version": "0.1.0"}}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": [spec for _, spec in TOOLS.values()]}
    elif method == "tools/call":
        name = params.get("name")
        tool = TOOLS.get(name) if isinstance(name, str) else None
        try:
            if tool is None:
                raise ValueError("Unknown tool")
            args = params.get("arguments", {})
            if not isinstance(args, dict):
                raise ValueError("Arguments must be an object")
            handler, spec = tool
            properties = spec["inputSchema"]["properties"]
            if any(key not in properties or type(value) is not (str if properties[key]["type"] == "string" else int)
                   for key, value in args.items()):
                raise ValueError("Invalid tool arguments")
            result = _content(handler(**args))
        except (TypeError, ValueError) as exc:
            result = _content({"error": str(exc)}, error=True)
        except (OSError, KeyError):
            result = _content({"error": "无法读取数据源或保存报告"}, error=True)
    else:
        return {**base, "error": {"code": -32601, "message": "Method not found"}}
    return {**base, "result": result}


def main():
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
        except (ValueError, UnicodeError):
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            reply = (_response(request) if isinstance(request, dict) else
                     {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}})
        if reply is not None:
            sys.stdout.buffer.write(json.dumps(reply, ensure_ascii=False).encode("utf-8") + b"\n")
            sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
