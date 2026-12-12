"""Read public product and review data through the WooCommerce Store API."""

from datetime import datetime, timezone
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from html.parser import HTMLParser
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


DEFAULT_STORE = "https://www.1st-line.com"
COFFEE_ALIASES = {"家用咖啡机", "咖啡机", "home espresso machine", "espresso machine"}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class _PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.hidden += 1
        elif tag in {"br", "p", "li", "div", "tr"}:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.hidden = max(0, self.hidden - 1)
        elif tag in {"p", "li", "div", "tr", "td"}:
            self.parts.append(" ")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def _plain(value, limit=4000):
    parser = _PlainText()
    parser.feed(value or "")
    parser.close()
    return " ".join("".join(parser.parts).split())[:limit]


def price_bounds(value):
    if not value.strip():
        return Decimal(0), Decimal("Infinity"), None
    match = re.fullmatch(
        r"\s*(?P<start>[¥￥$£€])?\s*(?P<low>\d{1,12}(?:\.\d{1,6})?)"
        r"\s*(?:[-–~至]\s*(?P<end>[¥￥$£€])?\s*(?P<high>\d{1,12}(?:\.\d{1,6})?)|\+)\s*(?P<yuan>元)?\s*",
        value,
    )
    if not match:
        raise ValueError("价格范围格式示例：300-600 或 2000+")
    low = Decimal(match["low"])
    high = Decimal(match["high"]) if match["high"] else Decimal("Infinity")
    if low > high:
        raise ValueError("最低价格不能高于最高价格")
    symbols = {"¥": "CNY", "￥": "CNY", "元": "CNY", "$": "USD", "£": "GBP", "€": "EUR"}
    currencies = {symbols[symbol] for symbol in (match["start"], match["end"], match["yuan"]) if symbol}
    if len(currencies) > 1:
        raise ValueError("请使用同一种货币输入价格范围")
    return low, high, next(iter(currencies), None)


class WooCatalog:
    def __init__(self, store_url):
        parts = urlsplit(store_url.strip().rstrip("/"))
        if (parts.scheme != "https" or not parts.hostname or parts.username or parts.password
                or parts.query or parts.fragment or parts.path.startswith("//")):
            raise ValueError("EVO_ECOMMERCE_WOO_URL 须为店铺 HTTPS 根网址")
        self.store_url = parts.geturl()
        self.default_store = self.store_url == DEFAULT_STORE
        self.name = "1st-line Equipment" if self.default_store else parts.hostname
        self.opener = build_opener(_NoRedirect())

    def info(self):
        return {"source": "woocommerce-store-api", "name": self.name, "platform": "woocommerce",
                "source_url": self.store_url, "currency": "USD" if self.default_store else None}

    def _get(self, path, params=None):
        url = f"{self.store_url}/wp-json/wc/store/v1/{path}"
        if params:
            url += "?" + urlencode(params, quote_via=quote)
        request = Request(url, headers={"Accept": "application/json",
                                        "User-Agent": "EvoHarness/1.0 (WooCommerce Store API integration)"})
        try:
            with self.opener.open(request, timeout=12) as response:
                body = response.read(20_000_001)
                if len(body) > 20_000_000:
                    raise ValueError("店铺返回的数据超过大小限制")
                try:
                    data = json.loads(body)
                except (ValueError, UnicodeError) as exc:
                    raise ValueError("店铺未返回有效的 Store API JSON") from exc
                return data, response.headers
        except HTTPError as exc:
            exc.close()
            raise ValueError(f"{self.name} 的 Store API 请求失败（HTTP {exc.code}）") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise ValueError(f"暂时无法连接 {self.name} 的 Store API") from exc

    def _metadata(self):
        return {**self.info(), "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}

    @staticmethod
    def _product_id(product_id):
        match = re.fullmatch(r"woo-([1-9][0-9]{0,19})", product_id)
        if not match:
            raise ValueError("请使用当前 WooCommerce 查询返回的商品 ID，例如 woo-123")
        return match[1]

    @staticmethod
    def _product(row):
        prices = row["prices"]
        minor_unit = int(prices["currency_minor_unit"])

        def amount(value):
            return float(Decimal(int(value)).scaleb(-minor_unit)) if value not in (None, "") else None

        raw_range = prices.get("price_range")
        price = amount(prices.get("price"))
        if price == 0 and row.get("is_purchasable") is False:
            price = None
        return {
            "id": f'woo-{row["id"]}', "title": _plain(row["name"], 300),
            "brand": next((_plain(brand["name"], 120) for brand in row.get("brands", [])), None),
            "price": price, "currency": prices["currency_code"],
            "price_range": {"min": amount(raw_range.get("min_amount")), "max": amount(raw_range.get("max_amount"))} if raw_range else None,
            "rating": float(row["average_rating"]) if row.get("review_count") and row.get("average_rating") else None,
            "review_count": row.get("review_count"), "monthly_sales": None,
            "in_stock": row.get("is_in_stock"), "purchasable": row.get("is_purchasable"), "url": row.get("permalink"),
        }

    def search(self, category, platform, price_range, limit, currency):
        if platform and platform.casefold().strip() not in {"woocommerce", self.name.casefold()}:
            raise ValueError(f"当前连接的是 {self.name}（WooCommerce）。请使用该店铺，或配置对应平台的数据源。")
        category = category.strip()
        if not 1 <= len(category) <= 120:
            raise ValueError("关键词须为 1 到 120 字")
        filters = {"per_page": limit, "orderby": "popularity"}
        if category.casefold() in COFFEE_ALIASES:
            if self.default_store:
                filters["category"] = 14  # Home Espresso Machines on 1st-line
            else:
                filters["search"] = "espresso machine"
        else:
            filters["search"] = category
        low, high, symbol_currency = price_bounds(price_range)
        requested = currency.strip().upper() or symbol_currency
        if currency and symbol_currency and requested != symbol_currency:
            raise ValueError("价格符号和 currency 参数不一致")
        store_currency = self.info()["currency"]
        if store_currency is None and (price_range.strip() or requested):
            sample, _ = self._get("products", {**filters, "per_page": 1})
            if not sample:
                return {**self._metadata(), "category": category, "total": 0, "ranking_basis": "store_popularity", "products": []}
            store_currency = sample[0]["prices"]["currency_code"]
            scale = sample[0]["prices"]["currency_minor_unit"]
        else:
            scale = 2  # 1st-line exposes USD cents
        if requested and requested != store_currency:
            raise ValueError(f"当前店铺使用 {store_currency}，请用该币种输入价格。")
        if price_range.strip():
            filters["per_page"] = 25
            filters["min_price"] = int(low.scaleb(scale).to_integral_value(rounding=ROUND_CEILING))
            if high.is_finite():
                filters["max_price"] = int(high.scaleb(scale).to_integral_value(rounding=ROUND_FLOOR))
                if filters["min_price"] > filters["max_price"]:
                    raise ValueError(f"价格区间内没有可用的 {store_currency} 金额")
        rows, headers = self._get("products", filters)
        products = [self._product(row) for row in rows]
        total_header = headers.get("X-WP-Total", "")
        total = int(total_header) if total_header.isdigit() else None
        if price_range.strip():
            products = [row for row in products if row["currency"] == store_currency
                        and row["price"] is not None and low <= Decimal(str(row["price"])) <= high]
            total = len(products) if total is not None and total <= len(rows) else None
        return {**self._metadata(), "category": category,
                "currency": products[0]["currency"] if products else store_currency,
                "total": total, "ranking_basis": "store_popularity", "products": products[:limit]}

    def detail(self, product_id):
        row, _ = self._get(f"products/{self._product_id(product_id)}")
        return {**self._metadata(), **self._product(row), "sku": row.get("sku"),
                "description": _plain(row.get("short_description") or row.get("description")),
                "categories": [_plain(category["name"], 150) for category in row.get("categories", [])],
                "attributes": {_plain(attribute["name"], 100): [_plain(term["name"], 150) for term in attribute.get("terms", [])]
                               for attribute in row.get("attributes", [])}}

    def reviews(self, product_id, max_stars, limit):
        raw_id = self._product_id(product_id)
        rows, _ = self._get("products/reviews", {"product_id": raw_id, "orderby": "rating", "order": "asc", "per_page": limit})
        reviews = [{"id": row["id"], "stars": row["rating"], "quote": _plain(row["review"], 1600),
                    "verified_purchase": row.get("verified"), "reviewed_at_utc": row.get("date_created_gmt"),
                    "url": row.get("product_permalink")}
                   for row in rows if str(row.get("product_id")) == raw_id and 1 <= row["rating"] <= max_stars]
        return {**self._metadata(), "product_id": product_id, "max_stars": max_stars,
                "public_reviews_checked": len(rows), "reviews": reviews}
