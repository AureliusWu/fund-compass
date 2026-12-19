from strategy.backtest import _max_drawdown, backtest


def test_backtest_insufficient(make_navs):
    r = backtest({"nav_history": make_navs(n=100)})
    assert r["available"] is False
    assert "reason" in r


def test_backtest_runs(uptrend):
    r = backtest({"nav_history": uptrend})
    assert r["available"] is True
    for k in ("strategy", "benchmark", "outperform", "win_rate", "rebalances", "actions"):
        assert k in r
    assert r["strategy"]["total_return"] is not None
    assert len(r["actions"]) <= 12
    assert r["weights"]["定投"] == 0.75


def test_backtest_accepts_custom_weights(uptrend):
    custom = {"买入": 0.9, "定投": 0.8, "持有": 0.7, "减仓": 0.6}
    r = backtest({"nav_history": uptrend}, custom)
    assert r["available"] is True
    assert r["weights"] == custom


def test_backtest_never_reads_current_index_valuation(uptrend, monkeypatch):
    def fail_lookup(_code):
        raise AssertionError("历史回测不得读取当前指数 PE/PB")

    monkeypatch.setattr("strategy.timing._index_lookup", fail_lookup)
    monkeypatch.setattr("strategy.timing._index_unavailable_reason", fail_lookup)

    result = backtest({"code": "510300", "type": "指数型", "nav_history": uptrend})
    assert result["available"] is True
    assert all(action["signal"] for action in result["actions"])


def test_backtest_includes_realistic_friction(uptrend):
    r = backtest({"nav_history": uptrend})
    assert r["strategy_gross"]["total_return"] >= r["strategy"]["total_return"]
    assert r["friction_cost"] >= 0
    assert r["assumptions"]["buy_fee"] > 0
    assert "turnover" in r["actions"][0]


def test_backtest_stress_reports_high_cost_sensitivity(uptrend):
    r = backtest({"nav_history": uptrend}, include_stress=True)
    assert "stress" in r
    assert r["stress"]["return_drop"] >= 0


def test_max_drawdown_monotonic_up_is_zero():
    assert _max_drawdown([{"v": 1.0}, {"v": 1.1}, {"v": 1.2}]) == 0.0


def test_max_drawdown_detects_dip():
    # 1.0 → 1.2 → 0.9：从峰值 1.2 回撤到 0.9 = -25%
    assert _max_drawdown([{"v": 1.0}, {"v": 1.2}, {"v": 0.9}]) == -25.0


def test_reuses_monthly_evidence_without_looking_ahead(make_navs, monkeypatch):
    from importlib import import_module

    from strategy.timing import timing_signal

    history = make_navs(n=1080)
    calls = []

    def record(detail, *, use_current_index_valuation):
        assert use_current_index_valuation is False
        date = detail["nav_history"][-1]["date"]
        calls.append(date)
        # Full, untruncated historical input serves as the reference.
        full = [{"date": h["date"], "nav": h["nav"]} for h in history if h["date"] <= date]
        reference = timing_signal({"nav_history": full}, use_current_index_valuation=False)
        current = timing_signal(detail, use_current_index_valuation=False)
        assert current == reference
        return current

    monkeypatch.setattr(import_module("strategy.backtest"), "timing_signal", record)
    result = backtest({"nav_history": history}, include_stress=True)
    assert result["available"] and result["stress"]
    assert len(calls) == result["rebalances"] == len(set(calls))
    assert calls[-12:] == [row["date"] for row in result["actions"]]
    assert all(date < point["date"] for date, point in zip(calls, result["strategy"]["curve"]))


def test_prepared_runs_preserve_costs_without_mutating_inputs(make_navs):
    from strategy.backtest import prepare_backtest, simulate_backtest

    history = make_navs(n=920, r=-0.0002)
    detail = {"nav_history": history}
    plan = prepare_backtest(detail)
    weights = {"买入": 0.95, "持有": 0.55, "减仓": 0.15, "定投": 0.65}
    assumptions = {"min_hold_months": 3, "buy_fee": 0.002}
    first = simulate_backtest(plan, weights, assumptions)
    simulate_backtest(plan, {"减仓": 0.9}, {"buy_fee": 0.01}, include_stress=True)
    assert first == simulate_backtest(plan, weights, assumptions)
    assert first == backtest(detail, weights, assumptions)
    assert assumptions == {"min_hold_months": 3, "buy_fee": 0.002}
    assert detail["nav_history"] == make_navs(n=920, r=-0.0002)
