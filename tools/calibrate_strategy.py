#!/usr/bin/env python3
"""跨基金策略校准：只生成候选与审计建议，active 只能由管理员显式变更。"""
import argparse
import datetime as dt
import email.utils
import http.client
import json
import math
import os
import random
import socket
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from service.eastmoney import fetch_detail  # noqa: E402
from strategy.calibration import calibrate  # noqa: E402
from strategy import registry as strategy_registry  # noqa: E402
from strategy.registry import load_registry  # noqa: E402

SCREENER = ROOT / "frontend" / "public" / "data" / "screener.json"
REGISTRY = ROOT / "backend" / "data" / "strategy-params.json"
PUBLIC_REPORT = ROOT / "frontend" / "public" / "data" / "strategy-calibration.json"
MIN_VALID = int(os.environ.get("CALIBRATION_MIN_VALID", "12"))
MAX_FUNDS = int(os.environ.get("CALIBRATION_MAX_FUNDS", "30"))
FUND_API_BASE = os.environ.get("FUND_API_BASE", "").rstrip("/")
PRIVATE_READ_TOKEN = os.environ.get("PRIVATE_READ_TOKEN", "").strip()


def _bounded_env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(os.environ.get(name, str(default)))
    except (TypeError, ValueError):
        raise RuntimeError(f"{name} must be an integer") from None
    if not minimum <= value <= maximum:
        raise RuntimeError(f"{name} must be between {minimum} and {maximum}")
    return value


OUTCOME_ATTEMPTS = _bounded_env_int("CALIBRATION_OUTCOME_ATTEMPTS", 3, 1, 5)
OUTCOME_TIMEOUT_SECONDS = _bounded_env_int(
    "CALIBRATION_OUTCOME_TIMEOUT_SECONDS", 45, 1, 120,
)
OUTCOME_TOTAL_BUDGET_SECONDS = _bounded_env_int(
    "CALIBRATION_OUTCOME_TOTAL_BUDGET_SECONDS", 150, 1, 600,
)
OUTCOME_BACKOFF_SECONDS = _bounded_env_int(
    "CALIBRATION_OUTCOME_BACKOFF_SECONDS", 5, 0, 30,
)
OUTCOME_RETRY_AFTER_MAX_SECONDS = _bounded_env_int(
    "CALIBRATION_OUTCOME_RETRY_AFTER_MAX_SECONDS", 15, 0, 60,
)
OUTCOME_MAX_RESPONSE_BYTES = _bounded_env_int(
    "CALIBRATION_OUTCOME_MAX_RESPONSE_BYTES", 8 * 1024 * 1024, 1024, 16 * 1024 * 1024,
)
OUTCOME_READ_CHUNK_BYTES = 64 * 1024
HEALTH_MAX_BYTES = 64 * 1024
HEALTH_BUDGET_SECONDS = 210
HEALTH_TIMEOUT_SECONDS = 120
ALLOW_INSECURE_LOOPBACK = (
    os.environ.get("CALIBRATION_ALLOW_INSECURE_LOOPBACK", "").strip() == "1"
)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Never forward the private bearer credential to a redirect target."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        del req, fp, code, msg, headers, newurl
        return None

    def _reject_redirect(self, req, fp, code, msg, headers):  # noqa: ANN001
        del msg
        raise urllib.error.HTTPError(
            req.full_url, code, "private redirect rejected", headers, fp,
        )

    http_error_301 = _reject_redirect
    http_error_302 = _reject_redirect
    http_error_303 = _reject_redirect
    http_error_307 = _reject_redirect
    http_error_308 = _reject_redirect


OUTCOME_OPENER = urllib.request.build_opener(_NoRedirectHandler())


class _OutcomeTransientError(RuntimeError):
    pass


class _OutcomePermanentError(RuntimeError):
    pass


def sample_codes() -> list[tuple[str, str]]:
    funds = json.loads(SCREENER.read_text(encoding="utf-8")).get("funds") or []
    by_type: dict[str, list[str]] = {}
    for fund in funds:
        if fund.get("c") and fund.get("t"):
            by_type.setdefault(fund["t"], []).append(fund["c"])
    random.seed(20260709)
    selected: list[tuple[str, str]] = []
    while len(selected) < MAX_FUNDS:
        added = False
        for fund_type in sorted(by_type):
            codes = by_type[fund_type]
            if codes:
                selected.append((codes.pop(random.randrange(len(codes))), fund_type))
                added = True
                if len(selected) >= MAX_FUNDS:
                    break
        if not added:
            break
    return selected


def weight_key(weights: dict) -> str:
    return json.dumps(weights, ensure_ascii=False, sort_keys=True)


def write_json_atomic(path: Path, value: dict) -> None:
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def aggregate(rows: list[dict]) -> dict:
    valid = [row for row in rows if row.get("available")]
    accepted = [row for row in valid if row.get("accepted")]
    votes = Counter(weight_key(row["candidate_weights"]) for row in accepted)
    winner_key, winner_votes = votes.most_common(1)[0] if votes else (None, 0)
    winner_rows = [row for row in accepted if weight_key(row["candidate_weights"]) == winner_key]
    deltas = [
        row["validation"]["candidate"]["outperform"] - row["validation"]["baseline"]["outperform"]
        for row in winner_rows
    ]
    required_votes = max(5, math.ceil(len(valid) * 0.4))
    median_delta = round(statistics.median(deltas), 2) if deltas else None
    type_distribution = Counter(row.get("type") or "未知" for row in rows)
    valid_type_distribution = Counter(row.get("type") or "未知" for row in valid)
    max_type_share = (
        max(valid_type_distribution.values()) / len(valid)
        if valid_type_distribution and valid else 1
    )
    type_balance_ok = len(valid_type_distribution) >= 4 and max_type_share <= 0.4
    passed = (
        len(valid) >= MIN_VALID
        and winner_votes >= required_votes
        and median_delta is not None
        and median_delta >= 0.5
        and type_balance_ok
    )
    return {
        "sampled": len(rows),
        "valid": len(valid),
        "accepted": len(accepted),
        "winner_votes": winner_votes,
        "required_votes": required_votes,
        "median_validation_improvement": median_delta,
        "type_distribution": dict(type_distribution),
        "valid_type_distribution": dict(valid_type_distribution),
        "max_type_share": round(max_type_share, 3),
        "type_balance_ok": type_balance_ok,
        "passed": passed,
        "weights": json.loads(winner_key) if winner_key else None,
    }


def _retry_after_seconds(headers) -> int | None:  # noqa: ANN001
    if headers is None:
        return None
    raw = headers.get("Retry-After")
    if not isinstance(raw, str):
        return None
    value = raw.strip()
    if not value.isdigit():
        return None
    if len(value) > 10:
        return OUTCOME_RETRY_AFTER_MAX_SECONDS
    return min(int(value), OUTCOME_RETRY_AFTER_MAX_SECONDS)


def _outcome_endpoint() -> str:
    if any(character in FUND_API_BASE for character in ("\\", "\r", "\n", "\t", " ")):
        raise RuntimeError("FUND_API_BASE must be an HTTPS origin")
    try:
        parsed = urllib.parse.urlsplit(FUND_API_BASE)
        port = parsed.port
    except ValueError:
        raise RuntimeError("FUND_API_BASE must be an HTTPS origin") from None
    if (
        not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
        or parsed.path not in ("", "/")
    ):
        raise RuntimeError("FUND_API_BASE must be an HTTPS origin")
    loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    if parsed.scheme != "https" and not (
        parsed.scheme == "http" and loopback and ALLOW_INSECURE_LOOPBACK
    ):
        raise RuntimeError("FUND_API_BASE must be an HTTPS origin")
    host = f"[{parsed.hostname}]" if ":" in parsed.hostname else parsed.hostname
    authority = f"{host}:{port}" if port is not None else host
    return urllib.parse.urlunsplit((
        parsed.scheme,
        authority,
        "/api/private/strategy/outcomes",
        "",
        "",
    ))


def _bounded_read_transport(response):  # noqa: ANN001
    """Return stdlib-style read1/socket handles or fail closed."""
    read1 = getattr(response, "read1", None)
    socket_target = getattr(
        getattr(getattr(response, "fp", None), "raw", None),
        "_sock",
        None,
    )
    settimeout = getattr(socket_target, "settimeout", None)
    if not callable(read1) or not callable(settimeout):
        raise _OutcomePermanentError("unsupported_transport")
    return read1, settimeout


def _read_json_payload(response, deadline: float, limit: int) -> dict:  # noqa: ANN001
    content_length = response.headers.get("Content-Length") if response.headers else None
    expected = None
    if content_length is not None:
        if (not isinstance(content_length, str) or not content_length.isascii()
                or not content_length.isdigit() or response.headers.get("Transfer-Encoding")):
            raise _OutcomePermanentError("invalid_body")
        if len(content_length) > 10 or int(content_length) > limit:
            raise _OutcomePermanentError("response_too_large")
        expected = int(content_length)

    chunks: list[bytes] = []
    received = 0
    read1, settimeout = _bounded_read_transport(response)
    while received <= limit:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise _OutcomeTransientError("deadline_exceeded")
        try:
            settimeout(max(0.001, remaining))
            chunk = read1(min(
                OUTCOME_READ_CHUNK_BYTES,
                limit + 1 - received,
            ))
        except (TimeoutError, socket.timeout, urllib.error.URLError,
                http.client.IncompleteRead, ConnectionError, OSError):
            raise _OutcomeTransientError("network") from None
        if time.monotonic() >= deadline:
            raise _OutcomeTransientError("deadline_exceeded")
        if not chunk:
            break
        if not isinstance(chunk, bytes):
            raise _OutcomePermanentError("invalid_body")
        chunks.append(chunk)
        received += len(chunk)
        # HTTPResponse.read1 closes the underlying stream at Content-Length.
        # A second settimeout on that socket would turn a valid body into a
        # spurious network failure on connection-close responses.
        if isinstance(response, http.client.HTTPResponse) and response.isclosed():
            break
    if received > limit:
        raise _OutcomePermanentError("response_too_large")
    if expected is not None and received != expected:
        raise _OutcomeTransientError("incomplete_body")
    try:
        payload = json.loads(b"".join(chunks).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise _OutcomePermanentError("invalid_json") from None
    if time.monotonic() >= deadline:
        raise _OutcomeTransientError("deadline_exceeded")
    return payload


def _health_retry_after(headers) -> int | None:  # noqa: ANN001
    """Honor a single server delay. Never truncate a large delay into an early retry."""
    if headers is None:
        return None
    if hasattr(headers, "get_all"):
        values = headers.get_all("Retry-After", [])
        if len(values) > 1:
            return HEALTH_BUDGET_SECONDS
    raw = headers.get("Retry-After")
    if raw is None:
        return None
    if not isinstance(raw, str) or len(raw) > 80 or not raw.isascii():
        return HEALTH_BUDGET_SECONDS
    value = raw.strip()
    if value.isdecimal():
        return min(int(value), HEALTH_BUDGET_SECONDS)
    try:
        resume = email.utils.parsedate_to_datetime(value)
        if (resume.tzinfo is None or resume.utcoffset() != dt.timedelta(0)
                or email.utils.format_datetime(resume, usegmt=True) != value):
            return HEALTH_BUDGET_SECONDS
        return max(0, math.ceil(resume.timestamp() - time.time()))
    except (ValueError, TypeError, OverflowError, OSError):
        return HEALTH_BUDGET_SECONDS


def wait_for_api() -> None:
    """Wake the same origin without spending any of the private GET budget."""
    endpoint = urllib.parse.urljoin(_outcome_endpoint(), "/api/health")
    started = time.monotonic()
    deadline = started + HEALTH_BUDGET_SECONDS
    last_failure = "deadline"
    for attempt in range(1, 4):
        now = time.monotonic()
        if now >= deadline:
            break
        attempt_deadline = min(deadline, now + HEALTH_TIMEOUT_SECONDS)
        request = urllib.request.Request(
            endpoint, headers={"Accept": "application/json", "User-Agent": "sinan-calibration"},
            method="GET",
        )
        try:
            with OUTCOME_OPENER.open(request, timeout=attempt_deadline - now) as response:
                if response.status != 200:
                    raise _OutcomePermanentError("unexpected_status")
                health = _read_json_payload(response, attempt_deadline, HEALTH_MAX_BYTES)
            if time.monotonic() >= attempt_deadline:
                raise _OutcomeTransientError("deadline_exceeded")
            if (type(health) is not dict or health.get("service") != "fund-compass"
                    or health.get("status") != "ok"):
                raise _OutcomePermanentError("invalid_health")
        except urllib.error.HTTPError as ex:
            with ex:
                # Log only a validated status, never the URL, Location, reason or body.
                status = ex.code if type(ex.code) is int and 100 <= ex.code <= 599 else None
                last_failure = f"HTTP {status}" if status is not None else "invalid status"
                retry_after = _health_retry_after(ex.headers)
                if not (status in (408, 425) or (status == 429 and retry_after is not None)
                        or (status is not None and 500 <= status <= 599)):
                    raise RuntimeError(f"API readiness request rejected ({last_failure})") from None
        except (_OutcomeTransientError, urllib.error.URLError, http.client.HTTPException, OSError):
            last_failure = "network or timeout"
            retry_after = None
        except Exception:
            # Never relay an endpoint, provider response, or exception text to Actions.
            raise RuntimeError("API readiness response invalid") from None
        else:
            print(f"API ready after {attempt} attempt(s) in {time.monotonic() - started:.1f}s")
            return
        delay = max(5 * attempt, retry_after or 0)
        if attempt == 3 or time.monotonic() + delay >= deadline:
            break
        print(f"API readiness attempt {attempt}: {last_failure}, retry in {delay}s")
        time.sleep(delay)
    raise RuntimeError(f"API readiness unavailable within retry budget ({last_failure})")


def _outcome_error_message(code: str) -> str:
    messages = {
        "authentication_rejected": "outcome audit authentication rejected",
        "redirect_rejected": "outcome audit redirect rejected",
        "request_rejected": "outcome audit request rejected",
        "response_too_large": "outcome audit response exceeds byte limit",
        "invalid_body": "outcome audit returned an invalid body",
        "invalid_json": "outcome audit returned invalid JSON",
        "unsupported_transport": "outcome audit transport does not support bounded reads",
    }
    return messages.get(code, "outcome audit request failed")


def _require_outcome_return_budget(deadline: float, completed_attempts: int) -> None:
    if time.monotonic() >= deadline:
        raise RuntimeError(
            f"outcome audit unavailable after {completed_attempts} attempt(s): deadline_exceeded"
        ) from None


def fetch_outcomes() -> dict:
    """Read private governance with bounded GET-only cold-start recovery."""
    if not FUND_API_BASE:
        raise RuntimeError("FUND_API_BASE is required for outcome governance")
    if not PRIVATE_READ_TOKEN:
        raise RuntimeError("PRIVATE_READ_TOKEN is required for outcome governance")

    endpoint = _outcome_endpoint()
    overall_deadline = time.monotonic() + OUTCOME_TOTAL_BUDGET_SECONDS
    last_transient = "network"
    completed_attempts = 0
    payload = None
    for attempt in range(1, OUTCOME_ATTEMPTS + 1):
        remaining = overall_deadline - time.monotonic()
        if remaining <= 0:
            last_transient = "deadline_exceeded"
            break
        completed_attempts = attempt
        attempt_deadline = min(
            overall_deadline,
            time.monotonic() + OUTCOME_TIMEOUT_SECONDS,
        )
        req = urllib.request.Request(
            endpoint,
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {PRIVATE_READ_TOKEN}",
                "User-Agent": "sinan-calibration",
            },
            method="GET",
        )
        retry_after = None
        try:
            with OUTCOME_OPENER.open(
                req,
                timeout=max(0.001, attempt_deadline - time.monotonic()),
            ) as response:
                payload = _read_json_payload(response, attempt_deadline, OUTCOME_MAX_RESPONSE_BYTES)
            # Context cleanup belongs to this attempt, not an unbudgeted success path.
            if time.monotonic() >= attempt_deadline:
                raise _OutcomeTransientError("deadline_exceeded")
        except urllib.error.HTTPError as ex:
            status = ex.code if type(ex.code) is int else None
            retry_after = _retry_after_seconds(ex.headers)
            try:
                ex.close()
            except Exception:
                pass
            if status in (401, 403):
                raise RuntimeError(_outcome_error_message("authentication_rejected")) from None
            if status is not None and 300 <= status < 400:
                raise RuntimeError(_outcome_error_message("redirect_rejected")) from None
            if status in (408, 425, 429) or (status is not None and 500 <= status < 600):
                last_transient = "transient_http"
            else:
                raise RuntimeError(_outcome_error_message("request_rejected")) from None
        except _OutcomePermanentError as ex:
            raise RuntimeError(_outcome_error_message(ex.args[0])) from None
        except _OutcomeTransientError as ex:
            last_transient = ex.args[0]
        except (TimeoutError, socket.timeout, urllib.error.URLError,
                http.client.IncompleteRead, ConnectionError, OSError):
            last_transient = "network"
        except Exception:
            raise RuntimeError(_outcome_error_message("request_failed")) from None
        else:
            break

        payload = None
        if attempt >= OUTCOME_ATTEMPTS:
            break
        delay = min(
            OUTCOME_RETRY_AFTER_MAX_SECONDS,
            max(OUTCOME_BACKOFF_SECONDS * attempt, retry_after or 0),
        )
        remaining = overall_deadline - time.monotonic()
        if remaining <= delay:
            last_transient = "deadline_exceeded"
            break
        if delay:
            time.sleep(delay)

    if payload is None:
        raise RuntimeError(
            f"outcome audit unavailable after {completed_attempts} attempt(s): {last_transient}"
        ) from None
    return_deadline = min(overall_deadline, attempt_deadline)
    _require_outcome_return_budget(return_deadline, completed_attempts)
    if (
        not isinstance(payload, dict)
        or payload.get("redacted") is True
        or payload.get("available") is False
        or type(payload.get("total")) is not int
        or payload["total"] < 0
        or not isinstance(payload.get("summary"), list)
    ):
        raise RuntimeError("outcome audit returned an invalid or redacted contract")
    # Keep legacy validation unchanged; include its completion in the same real budget.
    _require_outcome_return_budget(return_deadline, completed_attempts)
    return payload


def require_public_calibration_inputs(outcomes: dict, current: dict) -> None:
    """Do not copy owner outcomes, including derived governance, into Git/Pages.

    This job only has public output destinations. Until private governance has
    durable authenticated storage, refuse publication when private evidence
    exists; leave both existing artifacts and the active strategy untouched.
    A verified empty dataset is different from an unavailable/redacted one.
    """
    governance = current.get("governance") or {}
    previous_evidence = governance.get("outcome_evidence") or {}
    if (
        type(outcomes.get("total")) is not int
        or outcomes["total"] != 0
        or outcomes.get("summary") != []
        or outcomes.get("items", []) != []
        or any(outcomes.get(key, 0) != 0 for key in ("mature", "pending"))
        or governance.get("poor_cycles", 0) != 0
        or any(value != 0 for value in previous_evidence.values())
        or governance.get("rollback_recommended", False) is not False
    ):
        raise RuntimeError("private governance storage is required before calibration publication")


def active_is_degraded(outcomes: dict | None, version: str) -> tuple[bool, dict]:
    """成熟的 20/60 日结果至少两个分组低命中，才算一个退化周期。"""
    rows = [
        row for row in ((outcomes or {}).get("summary") or [])
        if row.get("strategy_version") == version
        and row.get("horizon") in (20, 60)
        and row.get("samples", 0) >= 10
    ]
    poor = [row for row in rows if row.get("hit_rate", 100) < 40]
    return len(poor) >= 2, {
        "mature_groups": len(rows),
        "poor_groups": len(poor),
        "samples": sum(row.get("samples", 0) for row in rows),
    }


def review_policy(
    *,
    candidate_passed: bool,
    candidate_changed: bool,
    degraded: bool,
    frozen: bool,
    poor_cycles: int,
    rollback_available: bool,
) -> dict:
    """将校准和退化证据转为人工审核建议，不执行任何 active 变更。"""
    eligible = candidate_passed and candidate_changed and not degraded and not frozen
    rollback_recommended = poor_cycles >= 2 and rollback_available
    if rollback_recommended:
        recommendation = "review_rollback"
    elif poor_cycles >= 2:
        recommendation = "investigate_active_degradation"
    elif degraded:
        recommendation = "monitor_active_degradation"
    elif frozen:
        recommendation = "collect_more_evidence"
    elif eligible:
        recommendation = "review_candidate"
    elif candidate_passed:
        recommendation = "keep_active_same_parameters"
    else:
        recommendation = "keep_active_rejected_candidate"
    return {
        "active_change_policy": "explicit_admin_only",
        "candidate_eligible_for_admin_review": eligible,
        "rollback_recommended": rollback_recommended,
        "recommendation": recommendation,
    }


def _finite_number(value: object) -> bool:
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _finite_evidence(value: object) -> bool:
    if type(value) in (int, float):
        return _finite_number(value)
    if type(value) is dict:
        return all(_finite_evidence(item) for item in value.values())
    if type(value) in (list, tuple):
        return all(_finite_evidence(item) for item in value)
    return True


def validate_evaluation_rows(rows: list[dict]) -> None:
    """Incomplete/nonfinite calibration results are errors, never rejections."""
    for row in rows:
        if type(row.get("available")) is not bool:
            raise RuntimeError("calibration evaluation returned an invalid availability")
        if not row["available"]:
            continue
        if not _finite_evidence(row):
            raise RuntimeError("calibration evaluation returned incomplete or nonfinite evidence")
        weights = row.get("candidate_weights")
        validation = row.get("validation")
        if (
            type(row.get("accepted")) is not bool
            or type(weights) is not dict
            or set(weights) != {"买入", "定投", "持有", "减仓"}
            or not all(_finite_number(value) for value in weights.values())
            or type(validation) is not dict
        ):
            raise RuntimeError("calibration evaluation returned incomplete or nonfinite evidence")
        for name in ("baseline", "candidate"):
            metrics = validation.get(name)
            if type(metrics) is not dict or not all(
                _finite_number(metrics.get(key)) for key in ("outperform", "max_drawdown")
            ):
                raise RuntimeError("calibration evaluation returned incomplete or nonfinite evidence")
        if not _finite_number(
            validation["candidate"]["outperform"] - validation["baseline"]["outperform"]
        ):
            raise RuntimeError("calibration evaluation returned nonfinite improvement")


def evaluation_status(summary: dict, changed: bool, policy: dict) -> dict:
    """Emit operational decisions only, with no weights or owner governance."""
    passed = summary["passed"]
    eligible = policy["candidate_eligible_for_admin_review"]
    if type(passed) is not bool or type(changed) is not bool or type(eligible) is not bool:
        raise RuntimeError("calibration evaluation returned an invalid decision")
    if not passed:
        candidate, reason = "rejected", "candidate_rejected"
    elif not changed:
        candidate, reason = "no_change", "same_parameters"
    elif eligible:
        candidate, reason = "eligible", "private_sink_required"
    else:
        raise RuntimeError("calibration evaluation returned inconsistent eligibility")
    return {
        "schema": 1,
        "execution_status": "blocked" if eligible else "evaluation_completed",
        "candidate_status": candidate,
        "candidate_passed": passed,
        "candidate_changed": changed,
        "candidate_eligible_for_admin_review": eligible,
        "reason": reason,
        "publication_status": "BLOCKED_PRIVATE_SINK_REQUIRED" if eligible else "not_requested",
        "artifact_status": "not_created",
        "publish": False,
        "publication_accepted": False,
        "private_output_published": False,
        "registry_unchanged": True,
        "public_report_unchanged": True,
    }


def require_safe_status_output(status_output: Path) -> None:
    """Keep the receipt and its atomic-write scratch file off business files."""
    destinations = (
        status_output,
        status_output.with_suffix(status_output.suffix + ".tmp"),
    )
    # load_registry uses its module's configured path, which can differ from
    # this tool's legacy publication destination. Protect both identities.
    protected = (REGISTRY, PUBLIC_REPORT, Path(strategy_registry.REGISTRY_PATH))
    try:
        resolved = {path: path.resolve(strict=False) for path in (*destinations, *protected)}
        present = {}
        for path in (*destinations, *protected):
            try:
                path.stat()
            except FileNotFoundError:
                present[path] = False
            else:
                present[path] = True
        for destination in destinations:
            for business_file in protected:
                if resolved[destination] == resolved[business_file] or (
                    present[destination] and present[business_file]
                    and destination.samefile(business_file)
                ):
                    raise RuntimeError("calibration status output overlaps a protected business file")
    except OSError:
        raise RuntimeError("calibration status output identity could not be verified") from None


def main(*, evaluate_only: bool = False, status_output: Path | None = None) -> dict | None:
    if status_output is not None and not evaluate_only:
        raise RuntimeError("status output requires evaluation-only mode")
    if status_output is not None:
        require_safe_status_output(status_output)
    current = load_registry()
    outcomes = fetch_outcomes()
    require_public_calibration_inputs(outcomes, current)
    rows = []
    for index, (code, fund_type) in enumerate(sample_codes(), 1):
        try:
            result = calibrate(fetch_detail(code))
            rows.append({"code": code, "type": fund_type, **result})
            print(f"[{index}] {code} {fund_type} accepted={result.get('accepted')}")
        except Exception as ex:
            if evaluate_only:
                # Unhandled algorithm errors must not become a rejected candidate.
                # Expected unavailability is represented by calibrate(available=False).
                raise RuntimeError("calibration evaluation failed") from None
            rows.append({"code": code, "type": fund_type, "available": False, "error": str(ex)})
            print(f"[{index}] {code} failed: {ex}")

    if evaluate_only:
        validate_evaluation_rows(rows)
    summary = aggregate(rows)
    if evaluate_only and summary["valid"] < MIN_VALID:
        raise RuntimeError("calibration evaluation incomplete: insufficient valid samples")
    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).isoformat(timespec="seconds")
    active_version = current["active"].get("version") or "unknown"
    degraded, outcome_evidence = active_is_degraded(outcomes, active_version)
    previous_cycles = int((current.get("governance") or {}).get("poor_cycles") or 0)
    poor_cycles = previous_cycles + 1 if degraded else 0
    frozen = degraded or not summary["type_balance_ok"] or summary["valid"] < MIN_VALID
    changed = summary["weights"] != current["active"].get("weights")
    policy = review_policy(
        candidate_passed=summary["passed"],
        candidate_changed=changed,
        degraded=degraded,
        frozen=frozen,
        poor_cycles=poor_cycles,
        rollback_available=bool(current.get("history")),
    )
    if evaluate_only:
        status = evaluation_status(summary, changed, policy)
        if status_output is not None:
            # A source read or calibration must not replace a checked destination
            # with a business-file alias before the receipt is written.
            require_safe_status_output(status_output)
            write_json_atomic(status_output, status)
        print(json.dumps(status, ensure_ascii=False, allow_nan=False))
        return status
    candidate = {
        "version": "candidate-" + now[:10].replace("-", ""),
        "created_at": now,
        "weights": summary["weights"],
        "status": "passed" if summary["passed"] else "rejected",
        "eligible_for_admin_review": policy["candidate_eligible_for_admin_review"],
        "admin_review_recommendation": (
            "consider_promotion" if policy["candidate_eligible_for_admin_review"] else "no_active_change"
        ),
        "evidence": {key: value for key, value in summary.items() if key != "weights"},
    }
    output = {
        "schema": 1,
        "updated_at": now,
        "active": current["active"],
        "history": current.get("history") or [],
        "candidate": candidate,
        "governance": {
            "status": "frozen" if frozen else "healthy",
            "poor_cycles": poor_cycles,
            "outcome_evidence": outcome_evidence,
            **policy,
        },
    }
    if summary["passed"] and not changed:
        candidate["status"] = "same-as-active"

    REGISTRY.parent.mkdir(parents=True, exist_ok=True)
    write_json_atomic(REGISTRY, output)
    report = {
        "updated_at": now,
        "active": output["active"],
        "candidate": candidate,
        "governance": output["governance"],
        "summary": summary,
        "funds": [
            {
                "code": row["code"],
                "type": row["type"],
                "available": row.get("available", False),
                "accepted": row.get("accepted", False),
                "reason": row.get("reason") or row.get("error"),
            }
            for row in rows
        ],
    }
    write_json_atomic(PUBLIC_REPORT, report)
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--evaluate-only", action="store_true")
    mode.add_argument("--wait-for-api", action="store_true")
    parser.add_argument("--status-output", type=Path)
    args = parser.parse_args()
    if args.wait_for_api:
        if args.status_output is not None:
            parser.error("readiness does not create a calibration receipt")
        wait_for_api()
    else:
        main(evaluate_only=args.evaluate_only, status_output=args.status_output)
