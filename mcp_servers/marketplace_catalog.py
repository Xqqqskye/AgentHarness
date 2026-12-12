"""Read-only adapters for the Taobao and JD affiliate catalogs."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_FLOOR
from hashlib import md5
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener

if __package__:
    from .woo_catalog import _NoRedirect, _plain, price_bounds
else:
    from woo_catalog import _NoRedirect, _plain, price_bounds


CHINA_TIME = timezone(timedelta(hours=8))
TAOBAO_GATEWAY = "https://eco.taobao.com/router/rest"
JD_GATEWAY = "https://api.jd.com/routerjson"
PDD_GATEWAY = "https://gw-api.pinduoduo.com/api/router"


def _decimal(value):
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return result if result.is_finite() and 0 <= result <= 10**15 else None


def _count(value):
    number = _decimal(value)
    return int(number) if number is not None and number == number.to_integral_value() else None


def _price(fields, choices):
    for field, basis in choices:
        amount = _decimal(fields.get(field))
        if amount is not None and amount > 0:
            return {"price": float(amount), "price_basis": basis}
    return {"price": None, "price_basis": None}


def _url(value, domains):
    if not isinstance(value, str) or not value:
        return None
    value = f"https:{value}" if value.startswith("//") else value
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
        if parts.scheme in {"https", "http"} and not parts.username and not parts.password and any(
            host == domain or host.endswith(f".{domain}") for domain in domains
        ):
            return parts._replace(scheme="https").geturl()
    except ValueError:
        pass
    return None


def _md5_signature(params, secret):
    content = secret + "".join(f"{key}{params[key]}" for key in sorted(params)) + secret
    return md5(content.encode("utf-8"), usedforsecurity=False).hexdigest().upper()


def _rows(value, wrapper):
    if isinstance(value, dict):
        value = value.get(wrapper)
        if isinstance(value, dict):
            value = [value]
    if value is None:
        return []
    if not isinstance(value, list) or not all(isinstance(row, dict) for row in value):
        raise ValueError("平台返回的商品列表格式异常")
    return value


class MarketplaceCatalog:
    currency = "CNY"

    def __init__(self):
        self.settings = {key: os.environ.get(key, "").strip() for key in self.required_env}

    def info(self):
        return {"platform": self.platform, "name": self.name, "source": self.source, "currency": self.currency,
                "source_url": self.source_url, "configured": all(self.settings.values()), "reviews_supported": False}

    def _metadata(self):
        return {**self.info(), "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "coverage": "affiliate_catalog", "ranking_basis": self.ranking_basis}

    def _public_params(self, method, key):
        return {"method": method, "app_key": key, "format": "json", "v": self.version,
                "timestamp": datetime.now(CHINA_TIME).strftime("%Y-%m-%d %H:%M:%S"), "sign_method": "md5"}

    def _request(self, method, business_params):
        if not self.info()["configured"]:
            raise ValueError(f"{self.name}未配置。请在本地 .env 中填写 {'、'.join(self.required_env)} 后重启工作台。")
        app_key, secret = (self.settings[key] for key in self.required_env[:2])
        params = {**self._public_params(method, app_key), **business_params}
        params["sign"] = _md5_signature(params, secret)
        request = Request(self.gateway, data=urlencode(params).encode("ascii"),
                          headers={"Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded",
                                   "User-Agent": "EvoHarness/1.0"})
        try:
            with build_opener(_NoRedirect()).open(request, timeout=12) as response:
                body = response.read(4_000_001)
            if len(body) > 4_000_000:
                raise ValueError(f"{self.name}返回的数据超过大小限制")
            payload = json.loads(body)
        except HTTPError as exc:
            exc.close()
            raise ValueError(f"{self.name}网关请求失败（HTTP {exc.code}）") from exc
        except (URLError, OSError) as exc:
            raise ValueError(f"无法连接{self.name} HTTPS 网关，请检查网络后重试。") from exc
        except (json.JSONDecodeError, UnicodeError) as exc:
            raise ValueError(f"{self.name}网关未返回有效的 JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError(f"{self.name}返回的数据格式异常")
        if "error_response" in payload:
            error = payload["error_response"]
            code = (error.get("sub_code") or error.get("code") or error.get("error_code")) if isinstance(error, dict) else None
            self._api_error(code)
        return payload

    def _api_error(self, code):
        # Only expose a short identifier. Upstream error prose may echo signed parameters.
        safe_code = str(code)
        suffix = f"（{safe_code}）" if re.fullmatch(r"[A-Za-z0-9_.:-]{1,45}", safe_code) and code is not None else ""
        raise ValueError(f"{self.name}拒绝了商品查询{suffix}。请核对凭据、应用权限和请求配额。")

    def search(self, category, price_range, limit, currency, *, tmall_only=False):
        category = category.strip()
        if not 1 <= len(category) <= 120:
            raise ValueError("关键词须为 1 到 120 字")
        low, high, symbol = price_bounds(price_range)
        if any(code and code != self.currency for code in (currency.strip().upper(), symbol)):
            raise ValueError(f"{self.name}使用 CNY，请用人民币输入价格。")
        rows, total = self._search(category, low, high, 30 if price_range.strip() else limit, tmall_only)
        products = [self._product(row) for row in rows]
        products = [row for row in products if row["title"]]
        if price_range.strip():
            products = [row for row in products if row["price"] is not None and low <= Decimal(str(row["price"])) <= high]
            total = len(products) if total is not None and total <= len(rows) else None
        metadata = self._metadata()
        if tmall_only:
            metadata.update(platform="tmall", name="天猫（淘宝联盟）")
        return {**metadata, "category": category, "total": total, "products": products[:limit]}

    def detail(self, product_id):
        raw_id = product_id.removeprefix(f"{self.platform}-")
        rows = self._detail(raw_id)
        for row in rows:
            product = self._product(row)
            if product_id in (product["id"], f"{self.platform}-{row.get('input_item_iid', '')}"):
                return {**self._metadata(), **product}
        raise ValueError(f"{self.name}未返回该商品。请使用搜索工具返回的商品 ID。")


class TaobaoCatalog(MarketplaceCatalog):
    platform = "taobao"
    name = "淘宝联盟"
    source = "taobao-union-api"
    source_url = "https://pub.alimama.com/"
    version = "2.0"
    gateway = TAOBAO_GATEWAY
    required_env = ("EVO_TAOBAO_APP_KEY", "EVO_TAOBAO_APP_SECRET", "EVO_TAOBAO_ADZONE_ID")
    ranking_basis = "taobao_sales_30d"

    def _top(self, method, params):
        payload = self._request(method, params)
        result = payload.get(method.removeprefix("taobao.").replace(".", "_") + "_response")
        if not isinstance(result, dict):
            raise ValueError("淘宝联盟返回的数据格式异常")
        return result

    def _search(self, category, low, high, limit, tmall_only):
        adzone = self.settings[self.required_env[2]]
        if adzone and not re.fullmatch(r"[1-9][0-9]{0,19}", adzone):
            raise ValueError("EVO_TAOBAO_ADZONE_ID 须填写推广位 ID 的最后一段数字")
        params = {"q": category, "adzone_id": adzone, "page_size": limit, "page_no": 1,
                  "sort": "total_sales_des", "biz_scene_id": "1"}
        if tmall_only:
            params["is_tmall"] = "true"
        # TOP price filters accept whole yuan. Verify the exact range against returned prices.
        if low > 0:
            params["start_price"] = int(low.to_integral_value(rounding=ROUND_FLOOR))
        if high.is_finite():
            params["end_price"] = int(high.to_integral_value(rounding=ROUND_CEILING))
        result = self._top("taobao.tbk.dg.material.optional.upgrade", params)
        return _rows(result.get("result_list"), "map_data"), _count(result.get("total_results"))

    def _detail(self, raw_id):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,150}", raw_id):
            raise ValueError("请使用淘宝联盟搜索返回的商品 ID")
        result = self._top("taobao.tbk.item.details.upgrade.get", {"item_id": raw_id, "biz_scene_id": "1"})
        return _rows(result.get("results"), "tbk_item_detail")

    def _product(self, row):
        basic = row.get("item_basic_info") or {}
        prices = row.get("price_promotion_info") or {}
        raw_id = row.get("item_id")
        domains = ("taobao.com", "tmall.com", "tb.cn")
        direct = _url(basic.get("item_url"), domains)
        affiliate = _url((row.get("publish_info") or {}).get("click_url"), domains)
        if not direct and affiliate:
            parts = urlsplit(affiliate)
            numeric_id = parse_qs(parts.query).get("id", [""])[0]
            if parts.path == "/item.htm" and re.fullmatch(r"[0-9]{1,20}", numeric_id):
                direct = f"https://{parts.hostname}/item.htm?id={numeric_id}"
        quantity = _count(basic.get("quantity"))
        return {"id": f"taobao-{raw_id}" if raw_id else None, "title": _plain(basic.get("title"), 300),
                "brand": basic.get("brand_name"), "shop": basic.get("shop_title"), "currency": self.currency,
                **_price(prices, (("final_promotion_price", "estimated_checkout"), ("zk_final_price", "listing"))),
                "monthly_sales": _count(basic.get("volume")), "in_stock": quantity > 0 if quantity is not None else None,
                "rating": None, "url": direct or affiliate, "url_kind": "product" if direct else "affiliate" if affiliate else None}


class JdCatalog(MarketplaceCatalog):
    platform = "jd"
    name = "京东联盟"
    source = "jd-union-api"
    source_url = "https://jos.jd.com/jdunion"
    version = "1.0"
    gateway = JD_GATEWAY
    required_env = ("EVO_JD_APP_KEY", "EVO_JD_APP_SECRET")
    ranking_basis = "jd_attributed_orders_30d"

    def _query(self, method, params):
        payload = self._request(method, {
            "360buy_param_json": json.dumps(params, ensure_ascii=False, separators=(",", ":")),
        })
        key = method.replace(".", "_")
        wrapper = payload.get(f"{key}_responce") or payload.get(f"{key}_response")
        if not isinstance(wrapper, dict):
            raise ValueError("京东联盟返回的数据格式异常")
        if str(wrapper.get("code", "0")) != "0":
            self._api_error(wrapper["code"])
        result = wrapper.get("queryResult")
        if isinstance(result, str):
            try:
                result = json.loads(result)
            except json.JSONDecodeError as exc:
                raise ValueError("京东联盟返回的数据格式异常") from exc
        if not isinstance(result, dict):
            raise ValueError("京东联盟返回的数据格式异常")
        if str(result.get("code")) != "200":
            self._api_error(result.get("code"))
        return result

    def _search(self, category, low, high, limit, tmall_only):
        query = {"keyword": category, "pageIndex": 1, "pageSize": limit,
                 "sceneId": 1, "sortName": "inOrderCount30Days", "sort": "desc"}
        if low > 0:
            query["pricefrom"] = float(low)
        if high.is_finite():
            query["priceto"] = float(high)
        result = self._query("jd.union.open.goods.query", {"goodsReqDTO": query})
        return _rows(result.get("data"), "goodsResp"), _count(result.get("totalCount"))

    def _detail(self, raw_id):
        if not re.fullmatch(r"[A-Za-z0-9_=-]{1,150}", raw_id):
            raise ValueError("请使用京东联盟搜索返回的商品 ID")
        if re.fullmatch(r"[1-9][0-9]{0,18}", raw_id):
            result = self._query("jd.union.open.goods.promotiongoodsinfo.query", {"skuIds": raw_id})
            return _rows(result.get("data"), "promotionGoodsResp")
        result = self._query("jd.union.open.goods.query", {"goodsReqDTO": {"itemIds": [raw_id], "sceneId": 1}})
        return _rows(result.get("data"), "goodsResp")

    def _product(self, row):
        sku = row.get("skuId")
        raw_id = row.get("itemId") or sku
        prices = row.get("priceInfo") or {"price": row.get("unitPrice")}
        domains = ("jd.com", "jingdong.com")
        url = _url(row.get("materialUrl"), domains)
        if not url and isinstance(row.get("materialUrl"), str):
            url = _url("https://" + row["materialUrl"], domains)
        if not url and sku and re.fullmatch(r"[0-9]{1,19}", str(sku)):
            url = f"https://item.jd.com/{sku}.html"
        affiliate = url and urlsplit(url).hostname not in {"item.jd.com", "item.m.jd.com"}
        return {"id": f"jd-{raw_id}" if raw_id else None, "title": _plain(row.get("skuName") or row.get("goodsName"), 300),
                "brand": row.get("brandName"), "shop": (row.get("shopInfo") or {}).get("shopName"), "currency": self.currency,
                **_price(prices, (("lowestCouponPrice", "coupon"), ("lowestPrice", "promotion"), ("price", "listing"))),
                "monthly_sales": None, "attributed_orders_30d": _count(row.get("inOrderCount30Days", row.get("inOrderCount"))),
                "review_count": _count(row.get("comments")), "rating": None, "in_stock": None, "url": url,
                "url_kind": "affiliate" if affiliate else "product" if url else None}


class PddCatalog(MarketplaceCatalog):
    platform = "pdd"
    name = "拼多多（多多进宝）"
    source = "pdd-jinbao-api"
    source_url = "https://jinbao.pinduoduo.com/"
    gateway = PDD_GATEWAY
    required_env = ("EVO_PDD_CLIENT_ID", "EVO_PDD_CLIENT_SECRET", "EVO_PDD_PID")
    ranking_basis = "pdd_relevance"
    domains = ("yangkeduo.com", "pinduoduo.com", "pdd.cn")

    def _public_params(self, method, key):
        return {"type": method, "client_id": key, "timestamp": int(datetime.now(timezone.utc).timestamp()),
                "data_type": "JSON"}

    def _jinbao(self, method, wrapper, params):
        result = self._request(method, params).get(wrapper)
        if not isinstance(result, dict):
            raise ValueError("多多进宝返回的数据格式异常")
        return result

    def _placement(self, field):
        pid = self.settings["EVO_PDD_PID"]
        if pid and not re.fullmatch(r"[0-9]{1,20}_[0-9]{1,20}", pid):
            raise ValueError("EVO_PDD_PID 须填写多多进宝推广位的完整 PID")
        params = {field: pid}
        custom = os.environ.get("EVO_PDD_CUSTOM_PARAMETERS", "").strip()
        if custom:
            if len(custom.encode("utf-8")) > 64:
                raise ValueError("EVO_PDD_CUSTOM_PARAMETERS 最多 64 字节")
            params["custom_parameters"] = custom
        return params

    def _search(self, category, low, high, limit, tmall_only):
        params = {**self._placement("pid"), "keyword": category, "page": 1, "page_size": limit,
                  "sort_type": 0, "use_customized": "false"}
        bounds = {"range_id": 0}
        if low > 0:
            bounds["range_from"] = int(low.scaleb(2).to_integral_value(rounding=ROUND_CEILING))
        if high.is_finite():
            bounds["range_to"] = int(high.scaleb(2).to_integral_value(rounding=ROUND_FLOOR))
        if bounds.get("range_from", 0) > bounds.get("range_to", float("inf")):
            raise ValueError("该价格区间内没有可用的人民币金额")
        if len(bounds) > 1:
            params["range_list"] = json.dumps([bounds], separators=(",", ":"))
        result = self._jinbao("pdd.ddk.goods.search", "goods_search_response", params)
        return _rows(result.get("goods_list"), "goods_list"), _count(result.get("total_count"))

    def _detail(self, raw_id):
        if not re.fullmatch(r"[A-Za-z0-9_=-]{1,256}", raw_id):
            raise ValueError("请使用多多进宝搜索返回的商品 ID")
        result = self._jinbao("pdd.ddk.goods.detail", "goods_detail_response",
                             {**self._placement("pid"), "goods_sign": raw_id})
        rows = _rows(result.get("goods_details"), "goods_details")
        # A detail response can omit the identifier when the exact goodsSign was queried.
        if len(rows) == 1 and not rows[0].get("goods_sign"):
            rows = [{**rows[0], "goods_sign": raw_id}]
        return rows

    def detail(self, product_id):
        result = super().detail(product_id)
        if result["url"]:
            return result
        try:
            response = self._jinbao("pdd.ddk.goods.promotion.url.generate", "goods_promotion_url_generate_response",
                                    {**self._placement("p_id"), "goods_sign_list": json.dumps([product_id.removeprefix("pdd-")]),
                                     "generate_short_url": "true"})
            rows = _rows(response.get("goods_promotion_url_list"), "goods_promotion_url_list")
            if len(rows) == 1:
                for key in ("short_url", "mobile_short_url", "url", "mobile_url"):
                    url = _url(rows[0].get(key), self.domains)
                    if url:
                        return {**result, "url": url, "url_kind": "affiliate"}
        except ValueError as exc:
            return {**result, "link_note": str(exc)}
        return {**result, "link_note": "多多进宝未返回可用的商品链接"}

    def _product(self, row):
        goods_sign = row.get("goods_sign")
        goods_id = str(row.get("goods_id") or "")
        url = _url(row.get("goods_url"), self.domains)
        if not url and re.fullmatch(r"[1-9][0-9]{0,19}", goods_id):
            url = f"https://mobile.yangkeduo.com/goods.html?goods_id={goods_id}"
        group = _count(row.get("min_group_price"))
        normal = _count(row.get("min_normal_price"))
        coupon = _count(row.get("coupon_discount"))
        return {"id": f"pdd-{goods_sign}" if goods_sign else None, "title": _plain(row.get("goods_name"), 300),
                "brand": row.get("brand_name"), "shop": row.get("mall_name"), "currency": self.currency,
                "price": group / 100 if group else None, "price_basis": "group" if group else None,
                "normal_price": normal / 100 if normal else None,
                "coupon_amount": coupon / 100 if coupon and row.get("has_coupon") is True else None,
                "sales_hint": _plain(row.get("sales_tip"), 100) or None, "monthly_sales": None,
                "rating": None, "in_stock": None, "url": url, "url_kind": "product" if url else None,
                "description": _plain(row.get("goods_desc"), 2500)}


MARKETPLACES = {"taobao": TaobaoCatalog, "jd": JdCatalog, "pdd": PddCatalog}
PLATFORM_ALIASES = {"淘宝": "taobao", "淘宝联盟": "taobao", "天猫": "tmall", "tmall": "tmall",
                    "京东": "jd", "京东联盟": "jd", "jingdong": "jd",
                    "拼多多": "pdd", "多多进宝": "pdd", "pinduoduo": "pdd"}
