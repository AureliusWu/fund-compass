"""择时回测：按月用 V1 三层信号决定目标仓位，对比「一直持有」基准。

简化模型（非精确模拟，仅供策略验证参考）：
- 每月第一个交易日按截至当时的净值算信号 → 目标股票仓位 w；其余视为计息现金；
- 月间组合收益 = w × 基金涨跌 + 现金收益 - 换仓摩擦；基准为始终满仓持有。
- 默认计申赎费、滑点、现金收益和最短持有期，并同时返回无摩擦结果。
"""
import datetime as dt
from dataclasses import dataclass

from strategy.registry import DEFAULT_WEIGHTS, active_weights
from strategy.timing import HISTORICAL_SIGNAL_WINDOW, timing_signal

WEIGHT = DEFAULT_WEIGHTS
DEFAULT_ASSUMPTIONS = {
    "buy_fee": 0.0015,
    "sell_fee": 0.005,
    "slippage": 0.0002,
    "annual_cash_yield": 0.012,
    "min_hold_months": 1,
}


def _max_drawdown(curve):
    peak = 1.0
    mdd = 0.0
    for p in curve:
        peak = max(peak, p["v"])
        mdd = min(mdd, p["v"] / peak - 1)
    return round(mdd * 100, 2)


@dataclass(frozen=True, slots=True)
class MonthlyPeriod:
    start: str
    end: str
    signal: str
    fund_return: float
    days: int


@dataclass(frozen=True, slots=True)
class BacktestPlan:
    history_size: int
    periods: tuple[MonthlyPeriod, ...] = ()
    end: str | None = None
    reason: str | None = None


def prepare_backtest(detail: dict) -> BacktestPlan:
    """Calculate the historical evidence once within one data partition.

    The simulation intentionally uses the existing unit NAV projection.
    No current valuation, later observation, position or candidate weight
    participates in forming a signal.
    """
    history = detail.get("nav_history") or []
    navs = [{"date": h["date"], "nav": h["nav"]} for h in history if h.get("nav")]
    if len(navs) < 150:
        return BacktestPlan(len(history), reason="净值历史不足，无法回测")

    seen, points = set(), []
    for i, row in enumerate(navs):
        month = row["date"][:7]
        if month not in seen:
            seen.add(month)
            if i >= 120:
                points.append(i)
    if len(points) < 6:
        return BacktestPlan(len(history), reason="可回测区间不足")

    periods = []
    metadata = {key: detail.get(key) for key in ("code", "type", "name")}
    for i, j in zip(points, points[1:]):
        first = max(0, i + 1 - HISTORICAL_SIGNAL_WINDOW)
        signal = timing_signal(
            {**metadata, "nav_history": navs[first:i + 1]},
            use_current_index_valuation=False,
        )
        start, end = navs[i]["date"], navs[j]["date"]
        days = (dt.date.fromisoformat(end[:10]) - dt.date.fromisoformat(start[:10])).days
        periods.append(MonthlyPeriod(
            start, end, signal["signal"], navs[j]["nav"] / navs[i]["nav"] - 1, max(1, days),
        ))
    return BacktestPlan(len(history), tuple(periods), navs[-1]["date"])


def backtest(detail, weights=None, assumptions=None, include_stress=False):
    weights = weights or active_weights()
    return simulate_backtest(prepare_backtest(detail), weights, assumptions, include_stress)


def simulate_backtest(plan: BacktestPlan, weights, assumptions=None, include_stress=False):
    """Run a fresh account for each candidate or cost scenario."""
    if plan.reason:
        return {"available": False, "reason": plan.reason}
    assumptions = {**DEFAULT_ASSUMPTIONS, **(assumptions or {})}
    strat, gross, bench = 1.0, 1.0, 1.0
    strat_curve, gross_curve, bench_curve, actions = [], [], [], []
    previous_weight = 0.0
    months_since_change = assumptions["min_hold_months"]
    for period in plan.periods:
        target_weight = weights.get(period.signal, 0.5)
        if target_weight < previous_weight and months_since_change < assumptions["min_hold_months"]:
            w = previous_weight
        else:
            w = target_weight
        ret, days = period.fund_return, period.days
        cash_ret = (1 + assumptions["annual_cash_yield"]) ** (days / 365) - 1
        buy_turnover = max(0.0, w - previous_weight)
        sell_turnover = max(0.0, previous_weight - w)
        friction = (
            buy_turnover * assumptions["buy_fee"]
            + sell_turnover * assumptions["sell_fee"]
            + abs(w - previous_weight) * assumptions["slippage"]
        )
        strat *= 1 + w * ret + (1 - w) * cash_ret - friction
        gross *= 1 + w * ret + (1 - w) * cash_ret
        bench *= 1 + ret
        strat_curve.append({"date": period.end, "v": round(strat, 4)})
        gross_curve.append({"date": period.end, "v": round(gross, 4)})
        bench_curve.append({"date": period.end, "v": round(bench, 4)})
        actions.append({
            "date": period.start,
            "signal": period.signal,
            "weight": w,
            "target_weight": target_weight,
            "turnover": round(abs(w - previous_weight), 3),
            "friction": round(friction * 100, 4),
        })
        if w != previous_weight:
            months_since_change = 0
        else:
            months_since_change += 1
        previous_weight = w

    strat_ret = round((strat - 1) * 100, 2)
    gross_ret = round((gross - 1) * 100, 2)
    bench_ret = round((bench - 1) * 100, 2)
    wins = sum(1 for a, b in zip(strat_curve, bench_curve) if a["v"] >= b["v"])
    result = {
        "available": True,
        "start": plan.periods[0].start, "end": plan.end, "rebalances": len(plan.periods),
        "strategy": {"total_return": strat_ret, "max_drawdown": _max_drawdown(strat_curve), "curve": strat_curve},
        "strategy_gross": {
            "total_return": gross_ret,
            "max_drawdown": _max_drawdown(gross_curve),
            "curve": gross_curve,
        },
        "benchmark": {"total_return": bench_ret, "max_drawdown": _max_drawdown(bench_curve), "curve": bench_curve},
        "outperform": round(strat_ret - bench_ret, 2),
        "win_rate": round(wins / len(strat_curve) * 100, 1) if strat_curve else None,
        "actions": actions[-12:],
        "weights": weights,
        "assumptions": assumptions,
        "friction_cost": round(gross_ret - strat_ret, 2),
    }
    if include_stress:
        high_cost = {
            **assumptions,
            "buy_fee": assumptions["buy_fee"] * 2,
            "sell_fee": assumptions["sell_fee"] * 2,
            "slippage": max(assumptions["slippage"] * 2, 0.0005),
        }
        stressed = simulate_backtest(plan, weights, high_cost)
        result["stress"] = {
            "high_cost_return": (stressed.get("strategy") or {}).get("total_return"),
            "high_cost_outperform": stressed.get("outperform"),
            "return_drop": round(
                strat_ret - float((stressed.get("strategy") or {}).get("total_return") or 0),
                2,
            ),
            "stable": (
                stressed.get("available")
                and float(stressed.get("outperform") or 0) >= -2
            ),
        }
    return result
