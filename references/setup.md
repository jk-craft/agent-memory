# 运行条件与本地验收

## 先确定可用范围

- `$MEM` 是安装目录下 `scripts/memory.cjs` 的可信绝对路径。入口优先使用当前 Node.js 24，否则从 `NVM_DIR`（未设置时为 `~/.nvm`）的 `versions/node/` 按版本倒序核验并选择已安装的 24。不加载 shell 配置、不下载 Node；找不到则由运行方显式指定可信的 Node.js 24 路径。安装依赖时使用该 Node 同目录的 npm。
- `node "$MEM" doctor` 只检查本机 Node、内存 SQLite/FTS5、身份及配置目录是否存在。`npm test` 直接用 Node.js 24，临时目录隔离，不需要安装依赖。模拟向量和 CLI 只用于测试逻辑。
- 2.0 不读取旧包内审核库。部署前核实旧库为空；旧候选只接受仍符合新结构、项目授权和敏感内容约束的文件。保留旧版本和数据的独立备份，禁止在原数据目录直接试升级。
- 配置独立保存在 `workDir/.agent-memory/<scope>/<agentId>/config.json`，不在 Skill 包或会话目录中。不要从聊天传入 `agentId` 或 `workDir`，升级技能不重建配置。
  - `agentId` 解析顺序：`AGENT_MEMORY_AGENT_ID` > `AGENT_CONFIG_ID` > `agent_config_id`，均未设置时默认为 `default`（允许字母、数字、`_`、`.`、`-`，1～64 字符；若显式传入空串或非法值则拒绝执行）。
  - `workDir` 解析顺序：`AGENT_MEMORY_WORK_DIR` > `CLAUDE_PROJECT_DIR` > `CLAUDE_WORK_DIR` > `CODEX_WORK_DIR` > 当前工作目录（`cwd`）。Claude Code 和 Codex 在项目根目录运行时无需额外配置即可自动定位；若需跨仓库共享记忆，统一设置 `AGENT_MEMORY_WORK_DIR`。
- 先请负责人确认 scope、所有使用者均有权访问的 projects、检索模式 mode 及是否启用可选飞书集成。若有 AGENT_MEMORY_SCOPE 必须与 scope 一致；未注入时，只在该工作根下当前 Agent 仅有一个环境目录时自动读取。多环境必须由运行方明确指定 AGENT_MEMORY_SCOPE，不猜测、不回退。
- 同一系统账号下没有会话级文件隔离。命令行校验项目、提案、版本和证据，不核验外部表格修改人或任务来源。仅对可信流程开放维护命令；不能核实负责人决定就不执行 review。不要用用户自述、会话用户名环境变量或会话来源作为批准依据。保护 Skill、依赖、模型与配置；不落盘私人数据。

## 独立初始化（每项需另行确认）

1. 仅在空的、已备份的授权环境，按 `config.example.json` 生成确认后的 JSON，通过 stdin 传给 `node "$MEM" setup --init`。示例：`{"scope":"sandbox","projects":["example"],"mode":"lexical","feishu":null}`。不要照搬示例值。自动创建目录与仅属主读写的配置，已有配置则拒绝覆盖。后续 `node "$MEM" setup` 仅按现有配置补齐目录，不安装依赖、不写入正式知识。快照存 `snapshots/<版本摘要>/`，`CURRENT` 指向最后一次已发布版本，manifest 记录父版本。正式发布、审核和每日报告必须由同一受控单写者串行完成。不要假设 NFS 支持数据库锁；须验证跨 Pod 可见性、重建持久性、原子改名、目录同步、独占创建及权限。
2. `lexical` 只用内置 SQLite。`hybrid` 需审核包内锁文件并单独批准一种安装方式：`node "$MEM" setup --install-offline` 只使用当前账号的可信 npm 缓存；缓存不足会停止。仅在允许直连 `https://registry.npmjs.org/` 且明确批准联网时执行 `node "$MEM" setup --install-online`。两者均用 `npm ci --ignore-scripts`，不使用用户 npm 配置，不下载模型；在临时目录校验锁和直接依赖版本后改名至 `runtime/<doctor 返回的 runtime>/`，不覆盖已有版本。原生二进制须随包提供且匹配平台；安装成功不代表可以推理。
3. 由维护方单独核验并放置 Transformers.js 兼容 BGE-small-zh-v1.5（512 维、q8）至 `runtime/models/bge-small-zh-v1.5/`，含 config.json、tokenizer.json、tokenizer_config.json、onnx/model_quantized.onnx。配置 modelVersion（不可复用的版本标识）和 modelSha256（可信来源的量化文件小写 SHA-256）。受控部署须校验全套资源；入口另校验量化文件和依赖锁。模型离线加载，不自动降级。更换模型或依赖会重新建索引。
4. 用实际运行账号验证采集、召回与审核流程。`reindex` 只重建当前 UID 的 `/tmp/agent-memory-<uid>/...` 本地索引，不在 NFS 打开 SQLite。实测重建、查询、模型内存和真实业务同义题，再评估启用。旧缓存随 Pod 回收；历史快照、候选和报告按留存要求另行治理。单份文件上限 64 MiB。
5. 默认 `feishu: null` 不通知。如启用，配置前独立核实并填写 `feishu` 对象，字段见 [飞书 SOP](feishu.md)。不在包中存放实际 ID，配置中不得写入登录态或密钥；应用凭据由运行环境注入。仅在已授权的自动化任务中使用 `执行 agent-memory dream。`，普通问答不执行维护步骤。

## 修改现有配置

由负责人确认变更并暂停并发维护。只把要改的字段作为 JSON 通过 stdin 传入 `node "$MEM" setup --configure`。未传字段保留，不能改 agentId、workDir、scope 或 projects。该命令不安装依赖、不下载模型、不写记忆、不联系飞书。

- 切换到混合检索：同时传 mode=hybrid、modelVersion 和 modelSha256，依赖和模型按上文另行部署。校验通过前混合召回可能不可用，不会自动降级。切回全文仅传 `{"mode":"lexical"}`，同时清除配置中的模型标识和摘要，不删除模型文件。
- 接入或更换飞书：传完整的 feishu 对象，不局部合并；停用传 `{"feishu":null}`。更换应用或收件人必须先独立复核。
- 有效变更先在原目录备份为 `config.<随机编号>.bak`，再同目录原子替换；两者权限均为 0600。原值相同不重复备份。回退时核对备份归属，仅提取需恢复的可改字段重新确认并提交，不要展示备份内容。

## 完整只读自检

执行 `node "$MEM" doctor --full` 前核对安装目录及运行依赖可信。已配置飞书时先按[飞书 SOP](feishu.md)独立确认允许读取目标，否则只做基础检查。输出 JSON；按当前配置通过时退出 0，检查失败或未初始化时退出 1，先看 issues，不自动修复。

- 核对 nodePath、agentId、workDir、scope、mode，区分实例配置、目录、快照和临时索引检查。不创建目录或索引。首次缺配置时停在初始化提示；多环境时先明确环境。
- 仅 hybrid 模式验证锁文件、直接依赖版本、内存 SQLite 向量扩展、量化文件摘要、配置及分词器 JSON、离线 512 维推理。不能代替对全部依赖和模型资源的来源审核。
- 仅启用飞书时，以 bot 身份检查目标文件夹、表、字段和记录读取。首个失败后其余飞书步骤未执行。未启用或缺少前置条件的模块为 null。通过不证明写权限、消息投递或跨 Pod 持久性，这些需要另外授权验收。
