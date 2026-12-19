from strategy.calibration import WEIGHT, _objective, calibrate


def test_objective_rejects_missing_metrics():
    assert _objective({
        "available": True,
        "outperform": None,
        "strategy": {"max_drawdown": -8.0},
        "benchmark": {"max_drawdown": -10.0},
    }) == float("-inf")


def test_calibration_requires_enough_history(make_navs):
    result = calibrate({"nav_history": make_navs(n=300)})
    assert result["available"] is False
    assert result["accepted"] is False


def test_calibration_uses_holdout_period(make_navs, monkeypatch):
    history = make_navs(n=520)
    calls = []

    def fake_backtest(plan, weights=None):
        calls.append(plan.history_size)
        selected = weights or WEIGHT
        improved = selected["持有"] >= 0.6
        return {
            "available": True,
            "outperform": 2.0 if improved else 1.0,
            "strategy": {"max_drawdown": -8.0 if improved else -9.0},
            "benchmark": {"max_drawdown": -12.0},
        }

    monkeypatch.setattr("strategy.calibration.simulate_backtest", fake_backtest)
    result = calibrate({"nav_history": history})

    assert result["available"] is True
    assert result["accepted"] is True
    assert result["train_points"] == 364
    assert result["validation_points"] == 156
    assert max(calls) == 364
    assert min(calls) == 276


def test_calibration_rejects_validation_regression(make_navs, monkeypatch):
    history = make_navs(n=520)

    def fake_backtest(plan, weights=None):
        is_validation = plan.history_size < 300
        selected = weights or WEIGHT
        improved = selected["持有"] >= 0.6
        outperform = (2.0 if improved else 1.0) if not is_validation else (-1.0 if improved else 0.5)
        return {
            "available": True,
            "outperform": outperform,
            "strategy": {"max_drawdown": -8.0},
            "benchmark": {"max_drawdown": -12.0},
        }

    monkeypatch.setattr("strategy.calibration.simulate_backtest", fake_backtest)
    result = calibrate({"nav_history": history})

    assert result["available"] is True
    assert result["accepted"] is False
    assert "验证段" in result["reason"]


def test_short_training_period_returns_strict_json(make_navs):
    import json

    result = calibrate({"nav_history": make_navs(n=360)})
    assert result["available"] is False
    assert result["accepted"] is False
    assert result["train"] and all(row["objective"] is None for row in result["train"])
    json.dumps(result, allow_nan=False)


def test_candidate_runs_reuse_only_their_own_history(make_navs, monkeypatch):
    from strategy.backtest import prepare_backtest, simulate_backtest
    from strategy.calibration import CANDIDATES

    history = make_navs(n=1000)
    prepared, simulations = [], []

    def prepare(detail):
        plan = prepare_backtest(detail)
        prepared.append((plan, detail["nav_history"]))
        return plan

    def simulate(plan, weights):
        simulations.append(plan)
        return simulate_backtest(plan, weights)

    monkeypatch.setattr("strategy.calibration.prepare_backtest", prepare)
    monkeypatch.setattr("strategy.calibration.simulate_backtest", simulate)
    result = calibrate({"nav_history": history})
    assert result["available"]
    assert len(prepared) == 2
    (train, samples), (validation, held_out) = prepared
    assert samples == history[:700]
    assert held_out == history[580:]
    assert train is not validation
    assert len(simulations) == len(CANDIDATES) + 2
    assert all(plan is train for plan in simulations[:-2])
    assert all(plan is validation for plan in simulations[-2:])
