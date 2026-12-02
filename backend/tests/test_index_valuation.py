"""指数估值加载器测试：lookup 命中 / 未映射 / PE缺失 / 数据为空 / 降级说明。"""
from datetime import date, datetime, timedelta, timezone

import pytest

BEIJING_TODAY = datetime.now(timezone(timedelta(hours=8))).date()
TODAY = BEIJING_TODAY.isoformat()

# 人造估值数据（与 index-valuation.json 结构一致）
SAMPLE_VALUATION = {
    "updated": TODAY,
    "source": "legulegu",
    "indices": [
        {"name": "沪深300", "pe": 13.76, "pe_pct": 66.2, "pb": 1.44, "pb_pct": 31.2, "date": TODAY},
        {"name": "中证500", "pe": 33.19, "pe_pct": 71.0, "pb": 2.73, "pb_pct": 64.7, "date": TODAY},
        # 创业板指：有映射但 PE 分位缺失 → lookup 应返回 None
        {"name": "创业板指", "pe": None, "pe_pct": None, "pb": None, "pb_pct": None, "date": None},
    ],
    "unsupported": [
        {"name": "纳斯达克100", "reason": "海外指数 PE/PB 免登录历史分位源未接入，暂回退净值代理"},
    ],
}

SAMPLE_MAP = {"510300": "沪深300", "510500": "中证500", "159915": "创业板指数", "513100": "纳斯达克100"}


@pytest.fixture
def seeded_lookup(monkeypatch):
    """向 index_valuation 模块注入人造数据，测试后恢复原始值。"""
    import strategy.index_valuation as iv

    orig_val = iv._valuation_data
    orig_map = iv._index_map
    iv._valuation_data = SAMPLE_VALUATION
    iv._index_map = SAMPLE_MAP
    yield iv.lookup
    iv._valuation_data = orig_val
    iv._index_map = orig_map


class TestLookupHit:
    def test_hs300_etf(self, seeded_lookup):
        """沪深300 ETF 找到完整估值数据"""
        r = seeded_lookup("510300")
        assert r is not None
        assert r["index_name"] == "沪深300"
        assert r["pe"] == 13.76
        assert r["pe_pct"] == 66.2
        assert r["pb"] == 1.44
        assert r["pb_pct"] == 31.2
        assert r["source"] == "legulegu"
        assert r["updated"] == TODAY

    def test_zz500_etf(self, seeded_lookup):
        """中证500 ETF 找到估值数据"""
        r = seeded_lookup("510500")
        assert r is not None
        assert r["pe_pct"] == 71.0
        assert r["index_name"] == "中证500"

    def test_unmapped_fund(self, seeded_lookup):
        """未映射的基金返回 None"""
        assert seeded_lookup("000001") is None

    def test_mapped_but_pe_missing(self, seeded_lookup):
        """映射存在但 PE 分位为 None → 返回 None（回退到代理）"""
        assert seeded_lookup("159915") is None

    def test_unknown_code(self, seeded_lookup):
        """不存在的基金代码返回 None"""
        assert seeded_lookup("999999") is None


class TestLookupFallback:
    @pytest.mark.parametrize("source_date", [None, "", TODAY + "junk", TODAY.replace("-", ""), "2026-02-30"])
    def test_snapshot_date_never_renews_an_undated_or_invalid_index(self, monkeypatch, source_date):
        import strategy.index_valuation as iv

        invalid = {**SAMPLE_VALUATION, "indices": [{**SAMPLE_VALUATION["indices"][0], "date": source_date}]}
        monkeypatch.setattr(iv, "_valuation_data", invalid)
        monkeypatch.setattr(iv, "_index_map", {"510300": "沪深300"})
        assert iv.lookup("510300") is None
        assert iv.status()["usable"] is False
        assert "来源日期缺失或无效" in iv.unavailable_reason("510300")

    def test_stale_data_is_rejected(self, monkeypatch):
        import strategy.index_valuation as iv

        stale_date = (BEIJING_TODAY - timedelta(days=8)).isoformat()
        stale = {
            **SAMPLE_VALUATION,
            "updated": stale_date,
            "indices": [{**item, "date": stale_date} for item in SAMPLE_VALUATION["indices"]],
        }
        monkeypatch.setattr(iv, "_valuation_data", stale)
        monkeypatch.setattr(iv, "_index_map", SAMPLE_MAP)

        assert iv.lookup("510300") is None
        assert "已过期" in iv.unavailable_reason("510300")

    def test_empty_data(self, monkeypatch):
        """估值数据为空时所有 lookup 返回 None"""
        import strategy.index_valuation as iv

        orig_val = iv._valuation_data
        orig_map = iv._index_map
        iv._valuation_data = None
        iv._index_map = None
        try:
            assert iv.lookup("510300") is None
        finally:
            iv._valuation_data = orig_val
            iv._index_map = orig_map

    def test_alias_reason_for_missing_pe(self, monkeypatch):
        """映射别名会归一化，PE 缺失时给出具体回退原因"""
        import strategy.index_valuation as iv

        orig_val = iv._valuation_data
        orig_map = iv._index_map
        iv._valuation_data = SAMPLE_VALUATION
        iv._index_map = SAMPLE_MAP
        try:
            assert iv.unavailable_reason("159915") == "已映射至 创业板指，但 PE 分位缺失"
        finally:
            iv._valuation_data = orig_val
            iv._index_map = orig_map

    def test_unsupported_reason(self, monkeypatch):
        """unsupported 元信息用于说明海外指数回退"""
        import strategy.index_valuation as iv

        orig_val = iv._valuation_data
        orig_map = iv._index_map
        iv._valuation_data = SAMPLE_VALUATION
        iv._index_map = SAMPLE_MAP
        try:
            assert "海外指数 PE/PB" in iv.unavailable_reason("513100")
        finally:
            iv._valuation_data = orig_val
            iv._index_map = orig_map

    def test_empty_map(self, monkeypatch):
        """映射为空时返回 None"""
        import strategy.index_valuation as iv

        orig_map = iv._index_map
        iv._index_map = {}
        try:
            assert iv.lookup("510300") is None
        finally:
            iv._index_map = orig_map

    def test_map_has_index_not_in_valuation(self, monkeypatch):
        """映射指向的指数不在估值数据中 → 返回 None"""
        import strategy.index_valuation as iv

        orig_val = iv._valuation_data
        orig_map = iv._index_map
        iv._valuation_data = SAMPLE_VALUATION
        iv._index_map = {"588000": "科创50"}  # 映射存在但估值数据里没有
        try:
            assert iv.lookup("588000") is None
        finally:
            iv._valuation_data = orig_val
            iv._index_map = orig_map


class TestStatus:
    def test_fresh_snapshot_is_usable(self, monkeypatch):
        import strategy.index_valuation as iv

        monkeypatch.setattr(iv, "_valuation_data", SAMPLE_VALUATION)
        monkeypatch.setattr(iv, "_index_map", SAMPLE_MAP)
        result = iv.status()

        assert result["usable"] is True
        assert result["stale"] is False
        assert result["age_days"] == 0

    def test_stale_snapshot_reports_age_and_is_unusable(self, monkeypatch):
        import strategy.index_valuation as iv

        stale_date = (BEIJING_TODAY - timedelta(days=8)).isoformat()
        stale = {
            **SAMPLE_VALUATION,
            "updated": stale_date,
            "indices": [{**item, "date": stale_date} for item in SAMPLE_VALUATION["indices"]],
        }
        monkeypatch.setattr(iv, "_valuation_data", stale)
        monkeypatch.setattr(iv, "_index_map", SAMPLE_MAP)
        result = iv.status()

        assert result["usable"] is False
        assert result["stale"] is True
        assert result["age_days"] == 8

    def test_fresh_snapshot_label_cannot_hide_stale_index_row(self, monkeypatch):
        import strategy.index_valuation as iv

        stale_date = (BEIJING_TODAY - timedelta(days=8)).isoformat()
        mixed = {
            **SAMPLE_VALUATION,
            "updated": TODAY,
            "indices": [
                {**SAMPLE_VALUATION["indices"][0], "date": stale_date},
                SAMPLE_VALUATION["indices"][1],
            ],
        }
        monkeypatch.setattr(iv, "_valuation_data", mixed)
        monkeypatch.setattr(iv, "_index_map", {"510300": "沪深300", "510500": "中证500"})

        assert iv.lookup("510300") is None
        assert "已过期" in iv.unavailable_reason("510300")
        assert iv.lookup("510500") is not None
        assert iv.status()["usable"] is True

    def test_missing_snapshot_is_explicitly_unavailable(self, monkeypatch):
        import strategy.index_valuation as iv

        monkeypatch.setattr(iv, "_valuation_data", None)
        monkeypatch.setattr(iv, "_index_map", SAMPLE_MAP)
        result = iv.status()

        assert result["loaded"] is False
        assert result["usable"] is False
        assert result["stale"] is False
        assert result["age_days"] is None

    def test_fresh_snapshot_without_lookupable_mapping_is_unusable(self, monkeypatch):
        import strategy.index_valuation as iv

        monkeypatch.setattr(iv, "_valuation_data", SAMPLE_VALUATION)
        monkeypatch.setattr(iv, "_index_map", {"588000": "科创50"})

        result = iv.status()

        assert result["usable"] is False
        assert result["mapped_usable_indices"] == 0

    def test_beijing_date_rolls_over_before_utc_date(self):
        import strategy.index_valuation as iv

        utc_boundary = datetime(2026, 8, 8, 16, 0, tzinfo=timezone.utc)

        assert iv._beijing_today(utc_boundary) == date(2026, 8, 9)
