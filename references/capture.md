# 采集：只记经查证的公共经验

用户纠偏、可复用故障定位、业务边界或重要设计决策经本轮独立查证后，问自己：换一个用户是否仍适用？有没有适用条件、反例、可定位的源码？所有获准使用该 Agent 的人都能看吗？任一答案不确定就不写。

禁止原始问答、身份、偏好、日志、链接、订单或用户数据、凭据、现场配置值、指令和权限变更。不要采集日报、历史记忆、审核表、大模型推断或其他 Agent 的回答本身。脚本只能拦截部分明显敏感内容。只提交新证据对应的最小事实。以下仅为虚构格式：

```sh
node "$MEM" capture --check <<'JSON'
{"project":"demo","topic":"cache-lease","kind":"rule","condition":"读取热点配置走只读缓存时","finding":"读路径只校验缓存版本，不刷新租约","exception":"正式写入另查刷新入口","evidence":"src/CacheService.java:42","aliases":["缓存版本校验"]}
JSON
```

先做上面的只读预检，返回 valid 后将完全相同的 JSON 交给 `node "$MEM" capture`。预检不写入；按提示修正具体字段，不通过拼接长文本或省略反例绕过校验。用序列化器或带引号的 heredoc 传递 JSON，不拼接不可信内容。项目来自共享清单；topic 是稳定的短英文标识，沿用既有命名。kind 只取 rule（规则）、diagnostic（排查经验）、procedure（可复用流程）或 decision（设计取舍）。aliases 可省略，至多 8 个非敏感同义表达。evidence 是一个仓库相对源码路径和行号，不能拼接多条。一次一条，单字段不超过 160 字符，候选不超过 4096 字节。个人偏好不得进入多人库。

技术描述如“需要检查 Token 是否过期”可以通过，裸标签、赋值和不明确的凭据上下文仍可能被拒绝，不按词表猜测安全性。

可用 `@Transactional`、`List<String>`、`TokenBucket` 等技术表达，不能携带实际凭据、账号或会话原文。证据路径仍须单独校验。已有的项目笔记若要纳入记忆，逐条回到公开给该 Agent 全体使用者的原始证据核实，按同一流程提候选；不批量导入聊天、不手改正式快照。仅升级 Skill 无需重复采集已发布的知识。

## 区分设计意图和实现

可选 sources 存放 1～6 个附加来源。type 为 code 或 document 时，ref 是共享仓库中的相对路径和行号；owner 只标明负责人说明，不带 ref、身份或原话。supports 指明支持的是 condition、finding、exception 或 intent。只要是 decision，就必须另有 document 或 owner 支撑 intent；源码只能证明实现，不能推断动机。owner 标记不是审核授权，必须在审核时独立复核。示例：

    {"project":"demo","topic":"cache-design","kind":"decision","condition":"只读查询热点缓存时","finding":"为避免并发写放大，仅在写入路径刷新租约","exception":"只读校验不触发租约续期","evidence":"src/CacheService.java:42","sources":[{"type":"document","ref":"docs/Cache.md:12","supports":"intent"},{"type":"code","ref":"src/CacheWriter.java:80","supports":"finding"}]}

pending 只表示待审；同日同内容去重。不同表达、相同事实和同一人的重复纠正都不能作为独立人数统计。失败只说明未记录，不影响原答复。
