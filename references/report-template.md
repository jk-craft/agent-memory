# 团队记忆日报模板

按 [飞书 SOP](feishu.md) 操作。标题固定为 `{day}｜Agent 每日记忆进化报告`；同一专用目录、同一日期复用一篇。`day` 为 `YYYY-MM-DD`，`count` 取 dream 返回值，`proposalCount` 取 `proposals.length`。`reviewUrl` 仅用经独立核验的配置生成：`https://{domain}/base/{reviewBaseToken}?table={reviewTableId}`。

## 日报正文

以下为 DocxXML。替换占位符并转义，按提案重复 `<tbody>` 中的行。只写可共享的归纳和源码位置，不写聊天、身份、个人补充原文、日志或敏感值。没有确证写“待核”，不要把审核意见写成已生效事实。

```xml
<title>{day}｜Agent 每日记忆进化报告</title>
<callout emoji="💡"><p>报告日候选 {count} 条，形成 <b>{proposalCount} 项提案</b>。{今日截至整理时的增量、审核表本轮新增与更新、有效记忆数}{最重要的复核点或已核实的结论}</p></callout>
<h1 seq="auto">记忆使用情况</h1>
<p>截至{整理时间}，报告日记录检索 {searches} 次，非空 {hits} 次，命中率 {hitRate}。共返回 {returned} 条，已判断 {assessed} 条，其中直接支持 {direct} 条、核查线索 {lead} 条、舍弃 {discard} 条。</p>
<p>有定稿反馈的 {reported} 条中，登记采用 {adopted} 条，采用率 {adoptionRate}。当日收到明确纠偏 {corrections} 条。登记采用不代表用户确认正确。</p>
<p>{需复核的记忆版本与统计依据}</p>
<h1 seq="auto">复核要点</h1>
<p>请对照源码核实适用条件和例外，重点关注相互冲突的说法。</p>
<table>
  <colgroup><col width="150"/><col width="310"/><col width="230"/><col width="130"/></colgroup>
  <thead><tr>
    <th vertical-align="top"><p align="center">项目与主题</p></th>
    <th vertical-align="top"><p align="center">候选事实与例外</p></th>
    <th vertical-align="top"><p align="center">证据位置</p></th>
    <th vertical-align="top"><p align="center">生效状态</p></th>
  </tr></thead>
  <tbody><tr>
    <td vertical-align="top"><p>{项目与主题}</p></td>
    <td vertical-align="top"><p>{条件、结论、例外或分歧}</p></td>
    <td vertical-align="top"><p>{仓库相对路径:行号}</p></td>
    <td vertical-align="top"><p align="center">{主模块状态}</p></td>
  </tr></tbody>
</table>
<h1 seq="auto">历史反馈</h1>
<p>已采纳 {accepted} 条，修改后待复核 {revised} 条，已拒绝 {rejected} 条，暂缓 {deferred} 条。仍需处理 {openCount} 条。{核验失败或未同步的事项}{若 isolated 大于零，写“历史提案内容安全隔离若干项，请维护人单独核查。”并替换数量，不写原文或编号}</p>
<h1 seq="auto">审核入口</h1>
<p>在<a href="{reviewUrl}">审核表</a>填写“我的决策”和“我的补充”。填表不等于生效，结果以主模块为准。</p>
```

使用情况只读最后一次 dream 的 usage，按[统计口径](usage.md)填写。整理时间取 collectedAt 转北京时间。比率转百分数，null 写“无可计算样本”。无检索记录写“未登记检索”，仍单列当日纠偏；usage 缺失或 status 非 ok 时整节只写“使用统计不可用”，不填零。按 memories 仅列有纠偏的前五项（共享主题、版本、返回、登记采用和纠偏条数），说明可能来自早前调用；没有则去掉复核线索段。不得写入调用编号、批次摘要、原文或身份。未获授权外发统计时停止外发，不擅自改摘要。

将同步结果 summary 的统计逐项对齐。报告日和 todayBatch 分开写，后者是执行时的今日累计，不是本轮新建数；表新增、更新只取本轮回执。单列异常、补扫日期和跨主题解释（如设计意图与实现并不矛盾），按 proposalId 去重。历史反馈统计来自本轮实际处理回执，未执行时注明未执行，不能写成已成功。openCount 取 unresolved.length。报告日、今日与历史未结均无提案时才去掉表格和复核提示。候选为零写“该日无候选”，不推断无人纠偏；有候选而无提案时说明可核实的原因。更新只取需替换的正文，不重复写 `<title>`。中文用全角标点，保留路径、链接和标识原样。本次新增或修改的 XML 用内置 `node "$SKILL_DIR/scripts/normalize-report.cjs" < ./draft.xml > ./report.xml` 规范标点，更新正文则输出到 `body.xml`。复查数字、链接和证据后写入与回读。

## 私聊输入

将以下结构序列化为 `notify.json`。`reportUrl` 必须是回读核实的同域日报地址；摘要自动取自本轮同步回执，不手写。不传接收人、身份、审核链接或其他字段。

```json
{"day":"{day}","reportUrl":"https://{domain}/docx/{DOC}"}
```
