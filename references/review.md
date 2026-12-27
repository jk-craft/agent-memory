# 提案审核与版本恢复

仅限授权的维护流程。`node "$MEM" pending` 列出所有已整理提案和本地状态，含历史已决。审核表和截图只是反馈，不能自证谁操作了哪一版。只有经独立可信通道确认负责人的决定、具体事实及适用范围后，才可运行 review。没有可信审核来源时只同步待审和建议，禁止代批。

将 proposalId、proposalDigest、memoryId、baseRevision 原样从本地提案复制；必须同时匹配飞书对应行的字段、事实和证据，摘要不是签名。日期、证据及决定不能由模型擅自补齐。逐条串行，例中占位符需要替换：

```sh
node "$MEM" review <<'JSON'
{"proposalId":"<提案编号>","proposalDigest":"<原摘要>","memoryId":"demo/cache-lease","baseRevision":0,"decision":"accept","verifiedEvidence":"src/CacheService.java:42","expiresOn":"YYYY-MM-DD"}
JSON
```

| 负责人决定 | decision | 除四个不变字段及 decision 外只传以下字段 |
|---|---|---|
| 采纳 | accept | 独立复查源码后填 verifiedEvidence，必须与提案一致；expiresOn 为负责人确认的未来失效日（北京时间） |
| 修改 | revise | entry 为经脱敏的完整候选，项目和主题不变。产生 replacement，旧版关闭，新摘要必须再次确认 |
| 拒绝 | reject | 无，记录为 rejected |
| 暂缓 | defer | 无，继续保留在未结列表 |
| 撤回 | withdraw | 另需明确撤回授权，填当前提案的 verifiedEvidence。仅撤回当前生效项，不恢复旧值 |

存在 `entry.sources` 时，accept 和 withdraw 必须逐项独立核查后另传 `verifiedSources`，结构和内容与 sources 一致，不能只填主证据。明确区分当前实现、历史设计理由和现场状态；无法确认说明来源、证据不支持结论或涉及跨主题矛盾时不采纳，改写须再审。

同一主题版本变更时其他未决提案变 stale，不能直接采纳。先核对差异再 revise。撤回或过期不删除历史；恢复时依据旧快照重新查证、采集、审核，生成更高 revision，绝不直接回拨 CURRENT。若切换快照后未见回执，先重新读 pending 对账。不要猜测成功或重复提交。脚本核对字段与版本，不能替代维护人核实代码和审批来源。
