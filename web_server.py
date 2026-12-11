"""EvoHarness Studio — Glass-Box Agent Harness Web Server.

Dependency-free HTTP server exposing the live EvoHarness Agent Runtime,
structured session memory folding, Skills self-evolution provenance/history,
and online Replay + LLM-Judge evaluation.

Run with::

    python -m web_server
"""

from __future__ import annotations

import argparse
import asyncio
import json
import mimetypes
import os
import re
import threading
import time
import webbrowser
from concurrent.futures import Future
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Coroutine
from urllib.parse import urlparse

from agents.agent import Agent
from agents.main import _load_env_file, _resolve_api_config
from agents.online_skill_eval import (
    evaluate_online_skill_evolution,
    evaluate_online_skill_evolution_async,
)
from agents.skills import discover_skills


ROOT = Path(__file__).resolve().parent
WEB_ROOT = ROOT / "web"
STATE_DIR = ROOT / ".evo" if (ROOT / ".evo").is_dir() else ROOT / (".b" + "ear")
EVOLUTION_DIR = STATE_DIR / "skill-evolution"
SESSIONS_DIR = STATE_DIR / "sessions"

ALLOWED_PERMISSION_MODES = {"plan", "acceptEdits", "dontAsk"}


def _read_json_file(path: Path, default: Any) -> Any:
    if not path.is_file():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _read_jsonl_file(path: Path, limit: int | None = None) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    rows: list[dict[str, Any]] = []
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                item = json.loads(line)
                if isinstance(item, dict):
                    rows.append(item)
            except Exception:
                continue
    except Exception:
        return []
    if limit is not None and len(rows) > limit:
        return rows[-limit:]
    return rows


def _slugify(name: str) -> str:
    slug = re.sub(r"[^\w\-]+", "-", name.strip(), flags=re.UNICODE).strip("-")
    return slug or "skill"


def _load_persisted_folded_memory() -> dict[str, Any] | None:
    if not SESSIONS_DIR.is_dir():
        return None
    candidates = sorted(
        SESSIONS_DIR.glob("*.folded-memory.latest.json"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for path in candidates:
        data = _read_json_file(path, None)
        if isinstance(data, dict) and data.get("episode_memory"):
            return {**data, "_source": "persisted_session", "_file": path.name}
    return None


def _load_skill_history(skill_name: str, skill_dir: str) -> list[dict[str, Any]]:
    history_dir = EVOLUTION_DIR / "history"
    if not history_dir.is_dir():
        return []
    candidates = [
        history_dir / f"{_slugify(skill_name)}.jsonl",
        history_dir / f"{Path(skill_dir).name}.jsonl" if skill_dir else history_dir / "__none__",
    ]
    for path in candidates:
        if path.is_file():
            return _read_jsonl_file(path, limit=20)
    return []


def _collect_skills_catalog() -> list[dict[str, Any]]:
    discovered = discover_skills()
    usage_stats = _read_json_file(EVOLUTION_DIR / "skill_usage_stats.json", {})
    provenance_index = _read_json_file(EVOLUTION_DIR / "online_skill_provenance.json", {})
    eval_report = _read_json_file(EVOLUTION_DIR / "online_eval_report.json", {})
    eval_by_name = {
        str(item.get("skill") or ""): item
        for item in (eval_report.get("skills") or [])
        if isinstance(item, dict)
    }

    catalog: list[dict[str, Any]] = []
    seen: set[str] = set()

    for skill in discovered:
        seen.add(skill.name)
        stats = usage_stats.get(skill.name) or {}
        prov = provenance_index.get(skill.name) or {}
        ev = eval_by_name.get(skill.name) or {}
        skill_dir = str(getattr(skill, "base_dir", "") or "")
        skill_file = Path(skill_dir) / "SKILL.md" if skill_dir else None
        raw_markdown = ""
        if skill_file and skill_file.is_file():
            try:
                raw_markdown = skill_file.read_text(encoding="utf-8")
            except Exception:
                raw_markdown = ""

        history = _load_skill_history(skill.name, skill_dir)
        catalog.append(
            {
                "name": skill.name,
                "description": getattr(skill, "description", "") or "",
                "when_to_use": getattr(skill, "when_to_use", "") or "",
                "source": getattr(skill, "source", "project") or "project",
                "context": getattr(skill, "context", "inline") or "inline",
                "version": getattr(skill, "version", "") or prov.get("current_version") or "0.1.0",
                "tags": list(getattr(skill, "tags", []) or []),
                "allowed_tools": list(getattr(skill, "allowed_tools", []) or []),
                "skill_dir": skill_dir,
                "instructions": getattr(skill, "body", "") or raw_markdown,
                "raw_markdown": raw_markdown,
                "usage": {
                    "retrieved": int(stats.get("retrieved", 0) or 0),
                    "relevant": int(stats.get("relevant", 0) or 0),
                    "used": int(stats.get("used", 0) or 0),
                    "last_retrieved": stats.get("last_retrieved", ""),
                    "last_used": stats.get("last_used", ""),
                    "last_reason": stats.get("last_reason", ""),
                },
                "provenance": {
                    "source_count": int(prov.get("source_count", 0) or 0),
                    "last_action": prov.get("last_action", ""),
                    "last_time": prov.get("last_time", ""),
                    "sources": (prov.get("sources") or [])[-6:],
                },
                "history": history,
                "eval": {
                    "status": ev.get("status", "unobserved"),
                    "reasons": ev.get("reasons", []),
                    "pass_rate": (ev.get("eval") or {}).get("pass_rate", 0.0),
                    "rule_count": (ev.get("eval") or {}).get("rule_count", 0),
                    "rules": (ev.get("eval") or {}).get("rules", []),
                    "by_rule": (ev.get("eval") or {}).get("by_rule", []),
                    "failures": (ev.get("eval") or {}).get("failures", []),
                    "replay": ev.get("replay") or {"count": 0, "sources": []},
                    "candidate_eval": ev.get("candidate_eval") or {},
                    "promotion": (ev.get("artifacts") or {}).get("promotion") or {},
                },
            }
        )

    for name, prov in provenance_index.items():
        if name in seen or not isinstance(prov, dict):
            continue
        ev = eval_by_name.get(name) or {}
        stats = usage_stats.get(name) or {}
        catalog.append(
            {
                "name": name,
                "description": f"Provenance-tracked skill ({prov.get('last_action') or 'observed'})",
                "when_to_use": "",
                "source": "provenance",
                "context": "inline",
                "version": prov.get("current_version") or "draft",
                "tags": [],
                "allowed_tools": [],
                "skill_dir": "",
                "instructions": "",
                "raw_markdown": "",
                "usage": {
                    "retrieved": int(stats.get("retrieved", 0) or 0),
                    "relevant": int(stats.get("relevant", 0) or 0),
                    "used": int(stats.get("used", 0) or 0),
                    "last_retrieved": stats.get("last_retrieved", ""),
                    "last_used": stats.get("last_used", ""),
                    "last_reason": stats.get("last_reason", ""),
                },
                "provenance": {
                    "source_count": int(prov.get("source_count", 0) or 0),
                    "last_action": prov.get("last_action", ""),
                    "last_time": prov.get("last_time", ""),
                    "sources": (prov.get("sources") or [])[-6:],
                },
                "history": [],
                "eval": {
                    "status": ev.get("status", "unobserved"),
                    "reasons": ev.get("reasons", []),
                    "pass_rate": (ev.get("eval") or {}).get("pass_rate", 0.0),
                    "rule_count": (ev.get("eval") or {}).get("rule_count", 0),
                    "rules": (ev.get("eval") or {}).get("rules", []),
                    "by_rule": (ev.get("eval") or {}).get("by_rule", []),
                    "failures": (ev.get("eval") or {}).get("failures", []),
                    "replay": ev.get("replay") or {"count": 0, "sources": []},
                    "candidate_eval": ev.get("candidate_eval") or {},
                    "promotion": (ev.get("artifacts") or {}).get("promotion") or {},
                },
            }
        )

    return catalog


class StudioRuntime:
    """Own one long-lived EvoHarness Agent Runtime on a dedicated event loop."""

    def __init__(self, permission_mode: str = "acceptEdits") -> None:
        _load_env_file()
        api_base, api_key, use_openai = _resolve_api_config(None)
        self.model = os.environ.get("MODEL") or os.environ.get("MINI_CLAUDE_MODEL") or "deepseek-chat"
        self.api_base = api_base
        self._api_key = api_key
        self._use_openai = use_openai
        self.has_api_key = bool(api_key)
        self.provider = "OpenAI-compatible" if use_openai else "Anthropic-compatible"
        self.permission_mode = permission_mode if permission_mode in ALLOWED_PERMISSION_MODES else "acceptEdits"
        self.started_at = time.time()
        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._run_loop, name="evo-studio-loop", daemon=True)
        self._thread.start()
        self._agent: Agent | None = None
        self._chat_lock: asyncio.Lock | None = None
        self._ready = threading.Event()
        self._stats_lock = threading.Lock()
        self.turns_handled = 0

        async def setup() -> None:
            self._chat_lock = asyncio.Lock()
            if api_key:
                self._agent = self._create_agent()
            self._ready.set()

        self.submit(setup())
        self._ready.wait(timeout=10)

    def _run_loop(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._loop.run_forever()

    def submit(self, coro: Coroutine[Any, Any, Any]) -> Future[Any]:
        return asyncio.run_coroutine_threadsafe(coro, self._loop)

    def _create_agent(self) -> Agent:
        return Agent(
            permission_mode=self.permission_mode,
            model=self.model,
            api_base=self.api_base if self._use_openai else None,
            anthropic_base_url=self.api_base if not self._use_openai else None,
            api_key=self._api_key,
            enable_mcp=False,
            is_sub_agent=False,
        )

    def _runtime_snapshot(self) -> dict[str, Any]:
        agent = self._agent
        if not agent:
            return {
                "session_id": None,
                "permission_mode": self.permission_mode,
                "tokens": {"input": 0, "output": 0},
                "last_input_tokens": 0,
                "effective_window": 108000,
                "context_utilization": 0.0,
                "fold_count": 0,
                "tool_error_streak": 0,
                "same_tool_repeat_count": 0,
                "last_retrieved_skills": [],
                "pending_window_ready": False,
                "auto_skill_evolution": os.environ.get("EVO_AUTO_SKILL_EVOLUTION", "1") != "0",
            }

        utilization = (
            round(agent.last_input_token_count / agent.effective_window, 4)
            if agent.effective_window
            else 0.0
        )
        return {
            "session_id": agent.session_id,
            "permission_mode": agent.permission_mode,
            "tokens": agent.get_token_usage(),
            "last_input_tokens": agent.last_input_token_count,
            "effective_window": agent.effective_window,
            "context_utilization": utilization,
            "fold_count": agent._fold_count,
            "tool_error_streak": agent._tool_error_streak,
            "same_tool_repeat_count": agent._same_tool_repeat_count,
            "last_retrieved_skills": list(agent._last_retrieved_skill_hits or []),
            "pending_window_ready": agent._pending_skill_extraction_window is not None,
            "auto_skill_evolution": os.environ.get("EVO_AUTO_SKILL_EVOLUTION", "1") != "0",
        }

    def _latest_folded_memory(self) -> dict[str, Any] | None:
        agent = self._agent
        if agent and agent._folded_session_memories:
            return {**agent._folded_session_memories[-1], "_source": "live_session"}
        return _load_persisted_folded_memory()

    def status(self) -> dict[str, Any]:
        snap = self._runtime_snapshot()
        return {
            "ok": True,
            "mode": "live",
            "configured": self.has_api_key,
            "model": self.model,
            "provider": self.provider,
            "api_base": self.api_base or "default",
            "uptime_seconds": int(time.time() - self.started_at),
            "turns_handled": self.turns_handled,
            **snap,
        }

    def studio_state(self) -> dict[str, Any]:
        recent_provenance = _read_jsonl_file(EVOLUTION_DIR / "online_provenance.jsonl", limit=12)
        return {
            "ok": True,
            "runtime": self._runtime_snapshot(),
            "folded_memory": self._latest_folded_memory(),
            "recent_provenance": recent_provenance,
        }

    async def _chat(self, message: str) -> dict[str, Any]:
        if not self._agent or not self._chat_lock:
            raise RuntimeError("尚未配置 API Key，请先在项目根目录 .env 中配置模型接口，或切换到 Demo 模式体验。")
        async with self._chat_lock:
            before_prov = len(_read_jsonl_file(EVOLUTION_DIR / "online_provenance.jsonl"))
            before_folds = self._agent._fold_count
            started = time.perf_counter()
            result = await self._agent.run_once(message)
            # Wait briefly for any background skill evolution/usage tasks so UI sees fresh updates
            try:
                await asyncio.wait_for(self._agent.drain_background_skill_tasks(), timeout=8.0)
            except asyncio.TimeoutError:
                pass
            response_ms = int((time.perf_counter() - started) * 1000)
            with self._stats_lock:
                self.turns_handled += 1

            all_prov = _read_jsonl_file(EVOLUTION_DIR / "online_provenance.jsonl")
            new_prov = all_prov[before_prov:] if len(all_prov) > before_prov else []
            folded_now = self._agent._fold_count > before_folds
            return {
                **result,
                "response_ms": response_ms,
                "runtime": self._runtime_snapshot(),
                "folded_now": folded_now,
                "folded_memory": self._latest_folded_memory(),
                "new_provenance": new_prov,
            }

    def chat(self, message: str, timeout: float = 300) -> dict[str, Any]:
        return self.submit(self._chat(message)).result(timeout=timeout)

    def compact(self, timeout: float = 120) -> dict[str, Any]:
        async def do_compact() -> dict[str, Any]:
            if not self._agent or not self._chat_lock:
                raise RuntimeError("尚未配置 API Key，无法在 Live 模式执行实时折叠。")
            async with self._chat_lock:
                await self._agent.compact()
                return {
                    "runtime": self._runtime_snapshot(),
                    "folded_memory": self._latest_folded_memory(),
                }

        return self.submit(do_compact()).result(timeout=timeout)

    def set_permission_mode(self, mode: str) -> dict[str, Any]:
        if mode not in ALLOWED_PERMISSION_MODES:
            raise ValueError(f"不支持的权限模式：{mode}")
        self.permission_mode = mode

        async def apply_mode() -> dict[str, Any]:
            if self._agent:
                self._agent.permission_mode = mode
                self._agent._refresh_runtime_system_prompt()
            return self._runtime_snapshot()

        return self.submit(apply_mode()).result(timeout=10)

    def reset(self) -> dict[str, Any]:
        async def reset_agent() -> dict[str, Any]:
            old = self._agent
            if old is None:
                raise RuntimeError("尚未配置 API Key。")
            await old.drain_background_skill_tasks()
            await old._mcp_manager.disconnect_all()
            self._agent = self._create_agent()
            with self._stats_lock:
                self.turns_handled = 0
            return self._runtime_snapshot()

        return self.submit(reset_agent()).result(timeout=15)

    def run_eval(self, use_llm_judge: bool = True, timeout: float = 240) -> dict[str, Any]:
        async def do_eval() -> dict[str, Any]:
            if use_llm_judge and self._agent and self.has_api_key:
                side_query = self._agent._build_side_query(max_tokens=2400)
                return await evaluate_online_skill_evolution_async(side_query=side_query)
            return evaluate_online_skill_evolution()

        return self.submit(do_eval()).result(timeout=timeout)

    def close(self) -> None:
        async def cleanup() -> None:
            if self._agent:
                await self._agent.drain_background_skill_tasks()
                await self._agent._mcp_manager.disconnect_all()

        try:
            self.submit(cleanup()).result(timeout=10)
        finally:
            self._loop.call_soon_threadsafe(self._loop.stop)
            self._thread.join(timeout=5)


class EvoStudioHandler(BaseHTTPRequestHandler):
    runtime: StudioRuntime

    def log_message(self, fmt: str, *args: Any) -> None:
        print(f"[evo-studio] {self.address_string()} - {fmt % args}")

    def _json(self, data: dict[str, Any], status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        size = int(self.headers.get("Content-Length", "0"))
        if size > 1_000_000:
            raise ValueError("请求内容过大。")
        raw = self.rfile.read(size)
        return json.loads(raw or b"{}")

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        try:
            if path == "/api/status":
                self._json(self.runtime.status())
                return
            if path == "/api/studio/state":
                self._json(self.runtime.studio_state())
                return
            if path == "/api/skills":
                self._json({"ok": True, "skills": _collect_skills_catalog()})
                return
            if path == "/api/eval/report":
                report = _read_json_file(EVOLUTION_DIR / "online_eval_report.json", None)
                if report is None:
                    report = evaluate_online_skill_evolution(write_report=False, write_artifacts=False)
                self._json({"ok": True, "report": report})
                return
        except Exception as exc:
            self._json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        requested = "index.html" if path == "/" else path.lstrip("/")
        target = (WEB_ROOT / requested).resolve()
        if WEB_ROOT.resolve() not in target.parents or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        body = target.read_bytes()
        mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{mime}; charset=utf-8" if mime.startswith("text/") else mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        try:
            payload = self._read_json()
            if path == "/api/chat":
                message = str(payload.get("message") or "").strip()
                if not message:
                    self._json({"ok": False, "error": "请输入消息。"}, HTTPStatus.BAD_REQUEST)
                    return
                result = self.runtime.chat(message)
                self._json({"ok": True, **result})
                return
            if path == "/api/session/compact":
                result = self.runtime.compact()
                self._json({"ok": True, **result})
                return
            if path == "/api/session/mode":
                mode = str(payload.get("mode") or "").strip()
                snap = self.runtime.set_permission_mode(mode)
                self._json({"ok": True, "runtime": snap})
                return
            if path == "/api/session/reset":
                snap = self.runtime.reset()
                self._json({"ok": True, "runtime": snap})
                return
            if path == "/api/eval/run":
                use_llm = bool(payload.get("use_llm_judge", True))
                report = self.runtime.run_eval(use_llm_judge=use_llm)
                self._json({"ok": True, "report": report, "skills": _collect_skills_catalog()})
                return
            self._json({"ok": False, "error": "接口不存在。"}, HTTPStatus.NOT_FOUND)
        except (ValueError, json.JSONDecodeError) as exc:
            self._json({"ok": False, "error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except Exception as exc:
            message = str(exc)
            if "401" in message or "Authentication" in message:
                message = "API 鉴权失败，请检查 .env 中的 API Key 与接口地址。"
            self._json({"ok": False, "error": message}, HTTPStatus.INTERNAL_SERVER_ERROR)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="EvoHarness Studio — Glass-Box Agent Harness UI")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--mode", default="acceptEdits", choices=sorted(ALLOWED_PERMISSION_MODES))
    parser.add_argument("--no-browser", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    runtime = StudioRuntime(permission_mode=args.mode)
    EvoStudioHandler.runtime = runtime
    server = ThreadingHTTPServer((args.host, args.port), EvoStudioHandler)
    url = f"http://{args.host}:{args.port}"
    print(f"EvoHarness Studio 已启动：{url}")
    print(f"模型：{runtime.model} · {runtime.provider} · 权限模式：{runtime.permission_mode}")
    if not runtime.has_api_key:
        print("提示：未检测到 API Key，Studio 将以只读 / 交互 Demo 模式运行。")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在关闭 EvoHarness Studio…")
    finally:
        server.server_close()
        runtime.close()


if __name__ == "__main__":
    main()
