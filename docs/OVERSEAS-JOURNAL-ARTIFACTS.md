# 海外任务运行日记：单 main 存储

此为公开非金融运行记录的存储变更，不是 v9 发布、生产数据库切换、自然窗口成功或数据恢复证明。应用版本与自动部署暂停不变。

## 固定归档和首次边界

- `docs/archive/overseas-run-journal-20261031.json`：冻结旧日志分支末端的完整原始 JSON 字节，不重写既有失败、零产出或日期。
- `docs/archive/overseas-journal-cutover-20261031.json`：闭集字段 `profile`（`overseas-ops-cutover-1`）、`repository`、`workflow_id`、`cutover_utc`、`legacy_tip`、`legacy_last_run_number`、`seed_sha256`、`protocol_blobs`。
- `protocol_blobs` 只包含 `tools/overseas_journal_artifact.py`、`tools/record_overseas_ops.py`、`tools/overseas_run_journal.py`、`.github/workflows/overseas-accuracy.yml` 的四个固定 Git blob OID。归档时按最终提交的 LF Git blobs 核定，不能用 Windows 换行后的文件 SHA 代替 Git OID。
- 切换前暂停该 workflow、排空运行与队列，再固定时间、最后原生 `run_number`、旧分支 tip/JSON SHA；完整旧 Git 历史另存自包含 bundle，并独立恢复/fsck。bundle 不上传仓库。

只有服务器当前 `run_number == legacy_last_run_number + 1` 且没有新协议前序运行，才允许首次使用固定 seed。API 查不到前序、网络失败、删除或过期都不是再次使用 seed 的许可。

## 累计 Artifact 合同

- 每次运行使用唯一 `overseas-public-journal-{run_id}-{attempt}` Artifact；只含一个普通、不可执行的 `overseas-run-journal.json` envelope，不含源码、密钥或私人数据。保留 90 天，不覆盖旧 Artifact。
- 仅固定仓库/workflow/main 的 `schedule` 或 `workflow_dispatch`，本轮服务器必须仍为 `in_progress`、attempt 恰为 1。不能使用 GitHub 的 Re-run 重跑旧 ID；需要新建一次 dispatch。失败/取消的前序同样需要核对，不能只找 success。
- 以完整有界分页和服务器时间选择唯一最近已完成前序，要求其原生 `run_number` 恰为当前减一。编号缺口、前序 rerun、早于本轮已开始的非终态、同秒终态歧义或协议代码不符固定拒绝。排除 PR/非 main 不代表可以跨编号缺口猜历史。
- 服务器 run ID/attempt/源 SHA 与 Artifact 身份、下载 SHA-256、ZIP 全体积、唯一条目/普通文件/无执行位、有限展开、JSON 闭集和 512 KiB/366 事件 codec 全部校验。原历史 seed 前缀必须完整保留，不导入/执行任一运行的代码。
- `restored` 在 provider 工作前保存原可用状态；后续早期失败仍可上传它。`restored` 和 `check_only` **没有为本轮记录事件**，也不填补缺失的自然窗口，不把失败改成成功。
- `terminal` 只能在原历史后追加本轮真实事件。恢复时若原事件声称执行成功而服务器最终 conclusion 不是 success，保留失败并拒绝继续，不改写事件或回退旧 seed。金融结果/CI 派发/最终 Artifact 上传仍是不同真相轴。
- 金融四文件仍仅由原封闭 publisher 单次普通推 main，固定 hook 仍核服务端旧 OID。未知 push/最终 main 后检失败不重试；日志上传不推进 main，不创建或推送 ops 分支，不另派发 CI。

## 只读切换验收

`workflow_dispatch` 的 `journal_check_only=true` 只恢复并重新发布相同原 journal 字节；不调用 producer、日历、金融发布、CI 派发或事件生成。stdout 只输出固定 checkpoint、字节数、事件数、SHA 和前序身份，不输出完整日志或 Token。

实际验收至少新建两次独立 check-only dispatch：第一轮核固定 seed，第二轮必须从第一轮实际 Artifact 恢复；两轮 journal SHA/字节数/事件数应完全相同。两轮成功只证明该真实存储载体/读取链，不证明自然定时或金融数据恢复。最后独立核远端仍只有 main，部署暂停，再恢复原自然 schedule。

## 2026-12-24 调度与审计

[第 123 次](https://github.com/AureliusWu/fund-compass/actions/runs/50841144389)跨日，未写预测。[第 124 次](https://github.com/AureliusWu/fund-compass/actions/runs/51083066028)和[第 125 次](https://github.com/AureliusWu/fund-compass/actions/runs/51353182884)分别延迟 476.60 和 459.38 分钟。两次均取得 3 份详情、21 条行情，3 份详情均为 `axis_base_ahead`。目标净值已经公布，禁止补预测。最后有效预测均超过 96 小时，独立审计拒绝发布。原日志保留这些结果。

[第 126 次](https://github.com/AureliusWu/fund-compass/actions/runs/51602767611)在切换前自然完成，北京时间 22:16:50 采集，延迟 461.83 分钟。三只基金同样已公布目标净值，未写预测或结算，原失败事件保留。逐份复核第 121～126 次工件的 ZIP 摘要、封套和前序日志。切换采用最后一次工件 `17774084394`，ZIP 的 SHA-256 为 `829bf7438a9dca4a08708406e61875e34485135a0c1ed8101d8141d6932759d0`，原文 11,703 字节，共 25 条事件。边界取第 126 次结束后一秒。

[GitHub 定时事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)可能延迟，也可能丢失。保留原 UTC 06:35，在同一工作流中增加北京时间工作日 02:53、06:53、10:53 的唤醒机会。不等待占用运行器，也不根据过去的延迟倒推观测时刻。每次都先按连续编号还原上次日志，再用当前真实时间判断。

1. 北京时间 14:30 前或周末只保留 `restored`，不写业务事件或金融工件。工作日的第一个合格触发沿用原生 14:35 观测基准、交易日历、目标日与已知净值检查。14:35 后超过 45 分钟仍标为同日晚到。
2. 当日已有定时事件时不重新采集。前次失败仍报错，终态不明且可能已写入时阻止再次发送。手动只读检查不占用交易日。未触发的日期不补事件，`standby` 不代表预测成功。
3. 本轮使用[独立切换清单](archive/overseas-journal-cutover-20261224.json)和[原始累计字节](archive/overseas-run-journal-20261224.json)。启用前核对前序运行、工件摘要和四个 Git blob。新边界前两次必须使用 `journal_check_only=true`，按前述规程验收。旧清单与历史日志不改。
4. 增加唤醒次数后，按连续的 120 天区间读取完整历史，每段最多四页，每页 100 次，最多四段，仍共享 30 秒总预算。服务器时间按秒划分，跨段重号、缺前序或超限拒绝。交易日期与事件各保留 366 条上限，触达任一边界前须重新审核归档。

三条计算路径按[上交所 2027 年休市通知](https://big5.sse.com.cn/site/cht/www.sse.com.cn/disclosure/announcement/general/c/c_20261223_10841920.shtml)加入 2027 年工作日休市日期。日历仅用于境内基金净值归属，海外行情仍须单独证明目标日期。2028 年尚未纳入。

## 故障和保留期

GitHub Artifact 不是永久灾备，过期或删除的 Artifact 可能完全不出现在 API 中。缺失前序或编号缺口必须停，不循环下载/上传、不改账号/源、不自动重置。保留原 run/Artifact/错误，按固定 archive/bundle 与可用累计 Artifact 另做显式、审查后的新 cutover；不能伪造事件。协议四文件改变同样需要审查存储迁移，不能随手改 manifest OID 洗掉不兼容历史。

此实现不修改套餐、不启用额外云资源或付费超额；Artifact 仍受仓库自身额度和 90 天保留设置约束，不承诺永久免费持久化。实际自然任务、API/源恢复及发布门禁独立验收。

## 2026-12-19 日志恢复

最后可核验的累计日志来自[第 104 次运行](https://github.com/AureliusWu/fund-compass/actions/runs/45666046597)的工件 `15046808642`。下载 ZIP 的 SHA-256 为 `354d5daba594c0b1762111ef6043a698b1dd1df8ce7c7dcc7676f2579973fb9b`。其中 9,900 字节、21 条事件的原文保存在 [12 月归档](archive/overseas-run-journal-20261219.json)。其父摘要和前 20 条事件与[第 103 次运行](https://github.com/AureliusWu/fund-compass/actions/runs/45456862000)一致，包含 10 月归档的完整前缀。

[第 105 次运行](https://github.com/AureliusWu/fund-compass/actions/runs/45866097415)报 `history_invalid`，当时的日志无法区分具体校验项。第 105 至 120 次均失败且没有累计日志工件，保留原生失败，不为这些日期补造事件。仅当运行详情已验证、列表完整但还未列出本次运行时，允许在原 30 秒预算内各等 1 秒和 2 秒再查列表。前序缺失、校验失败和下载失败均不回退。

[恢复清单](archive/overseas-journal-cutover-20261219.json)的边界为[第 120 次运行](https://github.com/AureliusWu/fund-compass/actions/runs/50302909541)结束后一秒，`2026-12-18T13:15:32Z`。合入前核对最新运行编号、队列和 main。若有新的运行，先复核边界。

依次从 main 新建第 121、122 次手动运行，均显式选择 `journal_check_only=true`。第一次使用冻结原文，第二次必须读回第一次成功上传的工件。逐次核验下载摘要、`check_only`、事件数及原文字节。下次业务运行还须验证第二次成功的检查工件。任何一步异常均停止，不重跑旧编号或跳过前序。检查不会补写金融文件，也不证明自然窗口已有预测。
