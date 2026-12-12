"""Read-only Bocha AI Web Search adapter for live Chinese e-commerce research."""

from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha1
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

if __package__:
    from .woo_catalog import _NoRedirect, _plain, price_bounds
else:
    from woo_catalog import _NoRedirect, _plain, price_bounds


BOCHA_ENDPOINT = "https://api.bochaai.com/v1/web-search"
VALID_FRESHNESS = {"oneDay", "oneWeek", "oneMonth", "oneYear", "noLimit"}
_CACHE: dict[str, dict] = {}


def _safe_url(value: object) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parts = urlsplit(value.strip())
        if parts.scheme in {"https", "http"} and parts.hostname and not parts.username and not parts.password:
            return parts.geturl()
    except ValueError:
        return None
    return None


def _extract_cny_price(text: str) -> float | None:
    if not text:
        return None
    patterns = (
        r"[¥￥]\s*(\d{2,6}(?:\.\d{1,2})?)",
        r"(\d{2,6}(?:\.\d{1,2})?)\s*元",
    )
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            try:
                val = float(match.group(1))
                if 1 <= val <= 500000:
                    return val
            except ValueError:
                continue
    return None


SELLING_POINT_KEYWORDS = (
    "性价比", "全自动", "半自动", "双锅炉", "PID", "控温", "20Bar", "15Bar", "奶泡", "蒸汽",
    "便携", "静音", "降噪", "续航", "快充", "大容量", "可拆洗", "防漏", "智能", "App",
    "加热", "免安装", "一键", "轻量化", "防水", "无线", "高颜值", "入门", "旗舰",
)


PAIN_KEYWORDS = (
    "差评", "缺点", "避坑", "踩坑", "吐槽", "退货", "翻车", "智商税", "后悔",
    "问题", "故障", "漏水", "噪音", "异味", "难洗", "难清洗", "不建议", "鸡肋",
    "异响", "松动", "卡顿", "掉漆", "太吵", "升温慢", "不耐用", "售后", "投诉",
)

SPAM_PATTERNS = (
    "比价网", "优惠价", "拍1发", "领券", "券后", "白菜价", "折扣网", "羊毛", "优惠券",
)


def _clean_review_target(target: str) -> str:
    text = re.sub(r"[-_|｜]\s*[^-_|｜]{2,20}$", "", target.strip())
    text = re.sub(r"(推荐|横评|盘点|排行榜|top\d+|测评|评测|怎么样|好不好)", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:60] or target.strip()[:60]


def _is_coupon_spam(item: dict) -> bool:
    blob = f"{item.get('site', '')} {item.get('title', '')} {item.get('snippet', '')}"
    spam_hits = sum(1 for kw in SPAM_PATTERNS if kw in blob)
    pain_hits = sum(1 for kw in PAIN_KEYWORDS if kw in blob)
    return spam_hits >= 1 and pain_hits == 0


def _pain_score(item: dict) -> int:
    blob = f"{item.get('title', '')} {item.get('summary', '')} {item.get('snippet', '')}"
    return sum(2 if kw in item.get("title", "") else 1 for kw in PAIN_KEYWORDS if kw in blob)


def _extract_pain_excerpt(text: str, limit: int = 320) -> str:
    if not text:
        return ""
    sentences = re.split(r"(?<=[。！？!?;\n])", text)
    matched = [s.strip() for s in sentences if any(kw in s for kw in PAIN_KEYWORDS)]
    if matched:
        joined = " ".join(matched)
        return joined[:limit] + ("…" if len(joined) > limit else "")
    return text[:limit] + ("…" if len(text) > limit else "")


def _extract_highlights(text: str, limit: int = 4) -> list[str]:
    if not text:
        return []
    found: list[str] = []
    lower = text.casefold()
    for kw in SELLING_POINT_KEYWORDS:
        if kw.casefold() in lower and kw not in found:
            found.append(kw)
            if len(found) >= limit:
                break
    return found


def _price_tier(price: float | None) -> str | None:
    if price is None:
        return None
    if price < 500:
        return "入门价位"
    if price <= 1500:
        return "中端主力"
    return "中高端"


class BochaCatalog:
    platform = "bocha"
    name = "博查联网选品"
    source = "bocha-web-search-api"
    source_url = "https://open.bochaai.com/"
    currency = "CNY"
    ranking_basis = "bocha_web_relevance"

    def __init__(self) -> None:
        self.api_key = (
            os.environ.get("EVO_BOCHA_API_KEY", "").strip()
            or os.environ.get("BOCHA_API_KEY", "").strip()
        )

    def info(self) -> dict:
        return {
            "platform": self.platform,
            "name": self.name,
            "source": self.source,
            "currency": self.currency,
            "source_url": self.source_url,
            "configured": bool(self.api_key),
            "reviews_supported": True,
        }

    def _metadata(self) -> dict:
        return {
            **self.info(),
            "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "coverage": "live_web_search",
            "ranking_basis": self.ranking_basis,
        }

    def web_search(self, query: str, freshness: str = "oneYear", limit: int = 8) -> dict:
        query = query.strip()
        if not 1 <= len(query) <= 200:
            raise ValueError("搜索关键词须为 1 到 200 字")
        if not self.api_key:
            raise ValueError(
                "博查搜索未配置。请在本地 .env 中填写 EVO_BOCHA_API_KEY（或 BOCHA_API_KEY）后重启工作台。"
                "免费额度申请：https://open.bochaai.com/"
            )
        if freshness not in VALID_FRESHNESS:
            freshness = "oneYear"
        count = max(1, min(int(limit), 20))
        payload = json.dumps(
            {
                "query": query,
                "freshness": freshness,
                "summary": True,
                "count": count,
            },
            ensure_ascii=False,
        ).encode("utf-8")
        request = Request(
            BOCHA_ENDPOINT,
            data=payload,
            headers={
                "Accept": "application/json",
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.api_key}",
                "User-Agent": "EvoHarness/1.0",
            },
            method="POST",
        )
        try:
            with build_opener(_NoRedirect()).open(request, timeout=15) as response:
                body = response.read(4_000_001)
            if len(body) > 4_000_000:
                raise ValueError("博查搜索返回的数据超过大小限制")
            raw = json.loads(body)
        except HTTPError as exc:
            exc.close()
            if exc.code in {401, 403}:
                raise ValueError("博查搜索 API Key 无效或余额不足，请检查 EVO_BOCHA_API_KEY。") from exc
            raise ValueError(f"博查搜索请求失败（HTTP {exc.code}）") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise ValueError("无法连接博查搜索网关，请检查网络后重试。") from exc
        except (json.JSONDecodeError, UnicodeError) as exc:
            raise ValueError("博查搜索未返回有效的 JSON") from exc

        if not isinstance(raw, dict):
            raise ValueError("博查搜索返回的数据格式异常")
        if raw.get("code") not in (None, 200, "200"):
            msg = _plain(str(raw.get("msg") or raw.get("message") or ""), 120)
            raise ValueError(f"博查搜索返回错误（{raw.get('code')}）：{msg or '请检查 API Key 与额度'}")

        data = raw.get("data") if isinstance(raw.get("data"), dict) else raw
        web_pages = data.get("webPages") if isinstance(data.get("webPages"), dict) else {}
        items = web_pages.get("value") if isinstance(web_pages.get("value"), list) else []

        results: list[dict] = []
        for row in items[:count]:
            if not isinstance(row, dict):
                continue
            title = _plain(row.get("name") or row.get("title") or "", 220)
            url = _safe_url(row.get("url"))
            site = _plain(row.get("siteName") or (urlsplit(url).hostname if url else "") or "", 80)
            site_icon = _safe_url(row.get("siteIcon"))
            snippet = _plain(row.get("snippet") or "", 600)
            summary = _plain(row.get("summary") or snippet, 1600)
            date = _plain(row.get("datePublished") or row.get("dateLastCrawled") or "", 40)
            if not title and not snippet:
                continue
            results.append(
                {
                    "title": title,
                    "url": url,
                    "site": site,
                    "site_icon": site_icon,
                    "date": date,
                    "snippet": snippet,
                    "summary": summary,
                }
            )
        return {
            **self._metadata(),
            "query": query,
            "freshness": freshness,
            "total": len(results),
            "results": results,
        }

    def search(self, category: str, price_range: str = "", limit: int = 10, currency: str = "") -> dict:
        category = category.strip()
        if not 1 <= len(category) <= 120:
            raise ValueError("关键词须为 1 到 120 字")
        low, high, symbol = price_bounds(price_range)
        if any(code and code != self.currency for code in (currency.strip().upper(), symbol)):
            raise ValueError("博查联网选品使用 CNY，请用人民币输入价格范围。")

        price_hint = f" {price_range.strip()}元" if price_range.strip() else ""
        query = f"{category}{price_hint} 热销 推荐 价格 卖点 评测 对比"
        res = self.web_search(query=query, freshness="oneYear", limit=limit)

        products: list[dict] = []
        for item in res["results"]:
            if _is_coupon_spam(item):
                continue
            combined = f"{item['title']} {item['summary']}"
            price = _extract_cny_price(combined)
            if price_range.strip() and price is not None:
                if not (float(low) <= price <= float(high)):
                    continue
            pid = "bocha-" + sha1(f"{item['url'] or item['title']}".encode("utf-8")).hexdigest()[:12]
            highlights = _extract_highlights(combined)
            tier = _price_tier(price)
            product = {
                "id": pid,
                "title": item["title"],
                "brand": None,
                "shop": item["site"] or "全网来源",
                "site_icon": item.get("site_icon"),
                "currency": self.currency,
                "price": price,
                "price_tier": tier,
                "price_basis": "extracted_from_web" if price is not None else None,
                "monthly_sales": None,
                "rating": None,
                "in_stock": None,
                "url": item["url"],
                "url_kind": "web_source" if item["url"] else None,
                "date": item["date"][:10] if item["date"] else "",
                "snippet": item["snippet"],
                "description": item["summary"],
                "tags": highlights or [tag for tag in (item["site"], "实时联网") if tag],
            }
            _CACHE[pid] = product
            products.append(product)

        return {
            **self._metadata(),
            "category": category,
            "query": query,
            "total": len(products),
            "products": products[:limit],
        }

    def detail(self, product_id: str) -> dict:
        cached = _CACHE.get(product_id)
        if not cached:
            raise ValueError("未找到该联网结果，请先使用博查联网选品搜索。")
        return {**self._metadata(), **cached}

    def search_reviews(self, target: str, limit: int = 8) -> dict:
        target = target.strip()
        if not 1 <= len(target) <= 120:
            raise ValueError("商品或品类名称须为 1 到 120 字")
        clean_target = _clean_review_target(target)
        query = f"{clean_target} 差评 缺点 踩坑 吐槽 退货 知乎 什么值得买"
        res = self.web_search(query=query, freshness="oneYear", limit=min(20, max(limit * 2, 12)))

        candidates = [item for item in res["results"] if not _is_coupon_spam(item)]
        scored = sorted(candidates, key=_pain_score, reverse=True)
        strong = [item for item in scored if _pain_score(item) > 0]

        if len(strong) < 2:
            fallback_query = f"{clean_target} 缺点 问题 后悔 不建议 投诉"
            fallback_res = self.web_search(query=fallback_query, freshness="oneYear", limit=10)
            seen_urls = {item.get("url") or item.get("title") for item in scored}
            for item in fallback_res["results"]:
                key = item.get("url") or item.get("title")
                if key in seen_urls or _is_coupon_spam(item):
                    continue
                seen_urls.add(key)
                scored.append(item)
            scored.sort(key=_pain_score, reverse=True)

        reviews = [
            {
                "stars": 2,
                "source": item["site"] or "全网口碑",
                "title": item["title"],
                "url": item["url"],
                "quote": _extract_pain_excerpt(item["summary"] or item["snippet"]),
                "pain_score": _pain_score(item),
                "date": item["date"],
            }
            for item in scored[:limit]
        ]
        return {
            **self._metadata(),
            "target": clean_target,
            "query": query,
            "reviews": reviews,
        }

    def reviews_for_id(self, product_id: str, limit: int = 8) -> dict:
        cached = _CACHE.get(product_id)
        target = cached["title"][:60] if cached else product_id.removeprefix("bocha-")
        data = self.search_reviews(target, limit=limit)
        return {**data, "product_id": product_id}
