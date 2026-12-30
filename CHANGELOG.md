# 0.8.6

接入 DSH 路由准入认证（`auth: 'required'` + `owner` Peer 校验），补齐 `package.json#engines.dsh`，加固客户端请求容错并精简 npm 包产物（兼容下限维持 `>=0.3.0-rc.1`，无新增依赖）。

- **HTTP 路由接入 DSH 路由准入**：`/sidechat/api` 路由显式声明 `auth: 'required'`，由 DSH `WebServer` 统一完成准入与认证；handler 入口强校验 `peer?.principal?.kind === 'owner'`（拒绝返回 `403` + `Cache-Control: no-store`），同时保留原有 `trust-fence.ts` 来源栅栏作为二次纵深防御。
- **客户端请求容错加固**：`src/client/api.ts` 显式传入 `credentials: 'same-origin'`，并对 DSH 准入层返回的非 JSON 拒绝响应（如 `401 / 403 / 503` 纯文本）做规范错误封装，避免未捕获的 `SyntaxError`。
- **声明对齐与兼容门禁**：`package.json` 补齐 `engines.dsh: ">=0.3.0-rc.1"`，`scripts/check-dsh-compat.mjs` 同步校验 `package.json` 与 `dsh.plugin.json` 的 `engines.dsh` 一致性。
- **元信息、文档与打包精简**：更新 `locale/*.json`、`dsh.plugin.json`、`package.json` 及 `README*.md` 的功能描述与独立定位（保留 `LICENSE` MIT 版权声明并在 README 文末致谢处注明早期原型来源）；npm 包剔除 `lib/**/*.map`、`src` 与调研文档。
- **回归测试补全**：更新全部 8 个路由测试文件的 `owner` Peer 入参，并在 `request-failure.test.ts` 与 `compat.test.ts` 新增 `auth: 'required'` 及缺失/非 `owner` 主体拒绝用例。

# 0.8.5

将主会话划词交互升级为默认**右键上下文菜单**（兼容下限维持 `>=0.3.0-rc.1`，无新增依赖）。

- **主会话划词默认改为右键菜单**：在主会话选中消息文本时不再立即弹出悬浮按钮；在选中文本区域内点击鼠标右键，弹出纵向桌面菜单，并列提供 **「复制」**、**「在侧边聊天中提问」** 以及（存在激活侧聊时）**「继续在激活的侧边聊天中提问」**。在选区外、输入框或侧边聊天面板内右键仍保留浏览器/宿主原生菜单。
- **新增设置项 `selectionMenuTrigger`**（默认 `contextmenu`）：在「设置 → 侧边聊天 → 选中文本菜单触发方式」可在 **右键菜单（推荐）** 与 **划词后立即弹出（经典）** 之间即时切换；侧边聊天回复内的「带回主会话」悬浮菜单保持不变。
- **交互与测试完善**：新增 `src/client/selection-menu-utils.ts`（`Range.getClientRects()` 逐行命中检测、四边视口翻转钳制与 `Clipboard API` → `execCommand` → 离屏 `<textarea>` 剪贴板回退链）及 13 条单元测试（共 10 个测试文件、55 条用例通过），并清理 `SidechatStore` 未使用的 `anchor` 状态。

# 0.8.4

跟进适配 DSH **0.4.0-rc.2**（非破坏性候选版修复更新，无插件 API 破坏性变更，兼容下限维持 `>=0.3.0-rc.1`）。

- **开发依赖与锁文件升至 `0.4.0-rc.2`**：23 个 `@deepseek-ai/dsh-*` 开发依赖与 `pnpm-lock.yaml` 对齐 `0.4.0-rc.2`（`cordis` 保持 `~4.3.0`、`schemastery` 保持 `~3.21.0`、`react` 保持 `^19.3.1`、`node` 保持 `^24.22.3 || >=26.13.1`）。
- **兼容性审计与下限维持**：DSH `0.4.0-rc.2` 仅包含文件新建默认权限调整（`0600` → `0644`）与分叉按钮展示修复，经类型检查、42 条单元测试及 `check-seed-exports` / `check-dsh-compat` 校验完全兼容，`peerDependencies` 与 `dsh.plugin.json` 的 `engines.dsh` 维持单一开区间 `>=0.3.0-rc.1`。
- **供应链白名单更新**：`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 补齐 `0.4.0-rc.2` 解析出的全部 `@deepseek-ai/*` 包版本（保留旧版本条目，通过 `pnpm check:age` 校验）。

# 0.8.3

修复 DSH `0.4.0-rc.1` 右侧停靠原生对话视图（`panelRenderer: 'embedded'`）中，第 2 轮及后续追问被 `ArchivedSessionGate` 拦截导致空回复的问题（兼容下限维持 `>=0.3.0-rc.1`）。

- **主路径采用原生 `origin: 'side'`**：新建侧聊优先以 `meta.origin = 'side'` 创建，由 DSH 原生从主会话列表与全局搜索隐藏并随父会话级联删除，全程不再归档；若运行在不支持 `origin: 'side'` 的旧版宿主上则自动回退为普通会话。
- **兜底修复 `installArchiveGuard`**：为历史侧聊与降级环境注册 `{ prepend: true }` 的 `agent/pre-step` 拦截器，在 `ArchivedSessionGate` 之前解归档；移除无效的 `turn/end` 监听，改用 `agent/status`（`idle`）与 `session/event`（`turn/end`）在真正空闲时重新归档。
- **冷侧聊唤醒优化**：`wakeColdChild` 在宿主提供 `ctx.agents.resume` 时优先使用 `resume` 唤醒，否则回退 `ctx.agents.create`。
- **回归测试补全**：更新并新增 5 条测试用例覆盖原生 `origin: 'side'`、嵌入式第 2/3 轮 `pre-step` 解归档及旧版宿主回退路径（共 9 个测试文件、42 条用例通过）。

# 0.8.2

切换至作用域 npm 包 `@alan_88454/dsh-side-chat-plus`，并启用 GitHub Actions OIDC Trusted Publishing 自动发布流水线（兼容下限与 DSH `0.4.0-rc.1` 适配内容同 `0.8.1`）。

# 0.8.1

跟进适配 DSH **0.4.0-rc.1**（同步 Cordis `~4.3.0` 与 Schemastery `~3.21.0`，经完整类型与行为审计无破坏性插件 API 变更，兼容下限维持 `>=0.3.0-rc.1`）。

- **开发依赖与锁文件升至 `0.4.0-rc.1`**：23 个 `@deepseek-ai/dsh-*` 开发依赖与
  `pnpm-lock.yaml` 对齐 `0.4.0-rc.1`（`cordis` 升至 `~4.3.0`、`schemastery` 升至
  `~3.21.0`、`react` 保持 `^19.3.1`、`node` 保持 `^24.22.3 || >=26.13.1`）。
- **DSH 0.4.0-rc.1 接口兼容性审计**：核查了 Cordis 4.3 关联服务分隔符（`uiSession.sessionStatus` 由 Cordis 4.3 自动兼容映射至 `uiSession:sessionStatus`，同时保持对 0.3.0 线兼容）、`ctx.on()` / `agentCtx.on()` 事件选项签名、`agents.create()` / `AgentModel` / `workspaceRegistry` 与 `dsh-web-frontend` 导出表，均完全兼容。
- **兼容性下限不变**：`peerDependencies` 与 `dsh.plugin.json` 的 `engines.dsh`
  维持单一开区间 `>=0.3.0-rc.1`。
- **供应链白名单更新**：`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`
  补齐 `0.4.0-rc.1` 解析出的全部 68 个 `@deepseek-ai/*` 包版本（含 `cordis@4.3.0`、`schemastery@3.21.0`、`cosmokit@1.11.0` 与 `cordis-plugin-*@1.3.0`，保留旧版本条目，通过 `pnpm check:age` 校验）。

# 0.8.0

完成对标 Codex 侧边聊天计划的 **Phase 4A + Phase 4B**：新增官方嵌入式原生对话视图（流式输出、`@文件` 引用、完整工具卡片与内联审批）、经典视图工具调用轨迹折叠行、`afterSeq` 增量历史同步与子会话待审批阻塞提示；所有 `@deepseek-ai/dsh-*` 兼容下限维持 `>=0.3.0-rc.1` 不变，无新增 peer 依赖。

- **官方嵌入式 `conversation.content` 对话视图（Phase 4B）**：
  - 在右侧栏停靠面板（`sidebar.right.pane.tab`）声明会话子槽位，由 DSH 渲染层自动注入 `SessionProvider` 与 `renderFactorySlot`（严格遵守客户端 Bundle 纯度门禁，不直接值导入跨插件模块），并通过 `sessions.retain(childId, { source: 'sidechat-plus', facets: { conversation: true } })` 持有普通子会话引用（不占用 `mainView`、不冒充 `subagent`）。
  - 停靠模式下默认使用原生 `conversation.content`（`variant: 'embedded'`），直接获得逐 Token 原生流式输出、完整工具调用树卡片、内联工具审批与提问卡片以及 `@文件` / `/` 原生输入区；保留顶部多侧聊切换栏、主会话问题弹框拆解答疑卡，并在底栏提供「带回最新回复 / 摘要带回最新回复」操作。
  - 在 Host 端为新建与唤醒的侧聊 Agent 挂载 `turn/end` 归档守护（`installArchiveGuard`），确保从嵌入式原生输入框发起追问结束后仍自动归档、不泄漏回左侧主会话栏。
  - 在「侧边聊天」设置面板新增「右侧栏侧聊对话视图」开关（`官方原生对话视图` / `经典轻量视图`）；若宿主环境不支持 `retain`、处于浮动模式或正在确认暂存选区，自动无缝回退经典视图。
- **工具调用轨迹折叠行（Phase 4A）**：
  - 扩展并导出 `foldTranscript`，解析 `tool/call`、`tool/result` 及 `assistant/message` 内的 `tool-call` / `tool_use` 块（按 `callId` 去重），输出带 `running` / `done` / `error` 状态、单行参数摘要与可展开详情的 `tool` 块。
  - 经典视图新增紧凑单行 `ToolCallRow` 折叠条，清晰展示侧聊正在调用的工具与关键参数。
- **`afterSeq` 增量同步（Phase 4A）**：
  - `sidechat.history` 支持可选 `afterSeq` 参数，最新事件序号未变化时直接返回 `{ unchanged: true, lastSeq }`，客户端轮询遇到无变化时跳过 React 状态更新与重渲染。
- **侧聊待审批 / 待交互阻塞提示（Phase 4A）**：
  - 客户端订阅追踪 `activeChildId` 的 `pendingInteraction`（兼容 `uiSession.sessionStatus` 与旧版 `pendingInteractions`），检测到工具审批或交互阻塞时在输入框上方弹出提示条，支持一键打开权限切换菜单（`调整权限`）或 `停止本轮`。
- **新增验收测试**：新增 `scripts/transcript-tools.test.ts` 与 `scripts/embedded-conversation.test.ts`（总计 9 个测试文件、38 条用例全部通过）。

# 0.7.0

对标 Codex 侧边聊天体验的功能大升级（Phase 1–3）：新增主会话 `/side`、`/btw` 斜杠命令、主会话上下文继承与 `reference-only` 边界声明、默认只读沙箱保护、冷主会话容错以及跨重启历史侧聊恢复与自动短标题；所有 `@deepseek-ai/dsh-*` 兼容下限维持 `>=0.3.0-rc.1` 不变。

- **主会话 `/side`、`/btw` 斜杠命令与快捷键**：
  - 在 Host 端注册 `/btw`（始终可用）与 `/side`（受设置开关控制，检测到启用中的 `@deepseek-ai/dsh-client-ui-sidechat` 时自动避让 `/side` 避免命令冲突）。
  - 无参直接回车仅展开侧聊面板并聚焦输入框，不创建空子会话；带问题文本或图片附件回车时直接复用已落盘的附件引用，在不打断主会话的前提下创建或追加到侧边聊天，并支持从子会话内触发时自动重定向到原主会话防止嵌套。
  - 客户端监听 `command/executed` 零延迟联动展开侧聊面板并切到最新子会话，同时防御式探测 `shortcuts` 服务注册 `dsh-side-chat.toggle` 切换命令。
- **主会话上下文继承 + `reference-only` 边界声明 + `read_main_session` 只读工具**：
  - 新建侧聊时默认读取主会话近期记录（涵盖进行中的第 1 轮已落盘步骤、用户提问、助手回复与精简单行 `tool/call` 摘要），按 24,000 字符预算从新到旧截断并转义 `<`，包装 `<main-session-context reference-only="true">` 与边界声明后以 `plugin:dsh-side-chat` 来源注入（对模型可见、对侧聊 UI 透明）。
  - 在子会话 `setup` 中探测工具注册服务，自动挂载只读工具 `read_main_session`，供侧聊模型在需要时查阅更早历史或主会话最新进展。
- **默认只读沙箱保护**：
  - 复用已有 `@deepseek-ai/dsh-sandbox-policy` 的 `setSandboxMode(session, 'read-only')`，新建侧聊默认启用只读沙箱防止与主会话并发改写工作区文件；需要时仍可在面板顶部随时切换权限预设，或在设置中改回「继承主会话」。
- **冷主会话免 `409` 与跨重启历史侧聊恢复 + 自动短标题**：
  - `sidechat.inherit` / `sidechat.start` / `sidechat.summarize` 在主会话未激活时自动回退至 `sessionQuery.readSession` 恢复 `cwd` 与最近一次模型路由，消除冷会话 `409` 报错。
  - `dsh-side-chat-sessions.json` 扩展保存自动提取的首问短标题 `title`（最多 24 字），DSH 重启后自动恢复历史侧聊列表，点开即可浏览记录、追问时按需唤醒子会话，删除时同步清理。
- **新增设置项与双语词条**：在「侧边聊天」设置面板新增 `/side` 开关、斜杠命令目标（新建 / 追加当前）、继承主会话上下文开关与默认权限策略（只读沙箱 / 继承主会话），附完整中英文文案。
- **新增验收测试**：补充 `scripts/slash-commands.test.ts` 与 `scripts/parent-context.test.ts`（总计 7 个测试文件、34 条用例全部通过）。

# 0.6.1

跟进适配 DSH **0.3.0-rc.5**（无破坏性插件 API 变更，平滑升级开发依赖与锁文件）。

- **开发依赖与锁文件升至 `0.3.0-rc.5`**：23 个 `@deepseek-ai/dsh-*` 开发依赖与
  `pnpm-lock.yaml` 对齐 `0.3.0-rc.5`（`cordis` 保持 `~4.2.1`、`schemastery` 保持
  `~3.20.1`、`node` 保持 `^24.22.3 || >=26.13.1`）。
- **兼容性下限不变**：`peerDependencies` 与 `dsh.plugin.json` 的 `engines.dsh`
  维持单一开区间 `>=0.3.0-rc.1`。
- **供应链白名单更新**：`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`
  追加 `0.3.0-rc.5` 条目（保留旧版本条目，通过 `pnpm check:age` 校验）。

# 0.6.0

全面适配 DSH **0.3.0-rc.4**（React 19、Cordis 4.2、Node 24 与新版客户端模块加载机制）。

- **下限上移到 `>=0.3.0-rc.1`**：DSH 0.3.0 升级到 React 19（`^19.3.1`）、Cordis 4.2
  （`~4.2.1`）、Schemastery `~3.20.1`、Node `^24.22.3 || >=26.13.1`，并将
  `uiSession.sessionStatus` 拆分为独立客户端子服务。所有 21 个 `@deepseek-ai/dsh-*`
  peer 与 `dsh.plugin.json` 的 `engines.dsh` 统一更新为单一开区间 `>=0.3.0-rc.1`，
  `devDependencies` 与锁文件固定到 `0.3.0-rc.4`（新增 `dsh-session-store`、
  `dsh-client-ui-session-status` 与 `dsh-web-frontend`）。
- **适配 `uiSession.sessionStatus` 客户端注入**：`package.json` 的 `dsh.client.inject`
  新增 `@deepseek-ai/dsh-client-ui-session-status`，`src/client/index.tsx` 的
  `inject` 新增 `'uiSession.sessionStatus'`，确保主会话运行状态与待回答问题弹框在
  0.3.0 线稳定可用。
- **桌面端 `file://` 传输地址兜底**：`src/client/api.ts` 在 Web 端继续使用同源相对路径
  `/sidechat/api/*`，在 Electron 桌面端（`file:` 协议）自动读取
  `globalThis.__DSH_TRANSPORT__.streamBaseUrl` 作为基址。
- **适配 0.3.0 客户端模块加载与 `check-seed-exports` 校验**：DSH 0.3.0 将
  `dsh-client-ui-primitives` 与 `dsh-client-ui-slots` 改为 `immediately` 客户端模块
  （不再内联进壳的冻结表）。`tsdown.config.ts` 的 `CLIENT_EXTERNALS` 补充
  `@deepseek-ai/cordis` 及 `/client` 子路径；`scripts/check-seed-exports.mjs` 新增本机
  `dsh-web-frontend` 探测与 `lib/client.js` 导出回退校验，在 0.3.0 线上继续真实拦截
  缺失导出。
- **供应链白名单与 CI 同步**：`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`
  补齐 0.3.0-rc.4 解析出的全部 `@deepseek-ai/*` 包（保留旧版本条目）；CI / Publish
  工作流升级到 Node 24。

# 0.5.2

0.5.1 的代码内容不变，**发布的安装阶段修复**。

- **0.5.1 在 CI 的 `Install dependencies` 阶段失败，npm 上没有 0.5.1**：本机
  `minimumReleaseAge=0`，而 CI 用 pnpm 默认的 1440 分钟，0.2.2-alpha.3 当天发布，锁文件里
  6 个条目过不了供应链闸门——
  `@deepseek-ai/dsh-official-bundles@0.2.2-alpha.3`、
  `@deepseek-ai/dsh-util-time@0.2.2-alpha.3`（dsh 的传递依赖）、
  `@deepseek-ai/cordis-plugin-group@1.0.6-alpha.2`、
  `@deepseek-ai/cordis-plugin-include@1.0.11-alpha.2`、
  `@deepseek-ai/cordis-plugin-loader@1.0.7-alpha.2`、
  `@deepseek-ai/cosmokit@1.8.7-alpha.2`。
  `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 已补齐这 6 条（名单覆盖该线解析出的
  **每一个**包，不只是点名的开发依赖）。
- **新增 `pnpm check:age`**（= `pnpm install --frozen-lockfile --config.minimumReleaseAge=1440`）：
  本机复现 CI 的供应链闸门，推之前必跑。
- AGENTS.md 规则 5 补上这次的教训与检查命令；版本号跳到 0.5.2（npm 不允许重发同一版本，
  失败的 `v0.5.1` tag 已删除）。

# 0.5.1

对照 DSH **0.2.2-alpha.3** 的 release notes 与真实运行时做的一轮兼容性修复。

- **修复「侧边聊天切换模型/思考难度在 0.2.2-alpha.3 上静默失效」**：该版本把模型选择
  从「插件持有的可变 ref + `installModelSelection(agentCtx, selection)`」改成
  **持久选择**——`agent.model.select()` 追加 `model/selection` 事件，步骤准备在提示词
  组装前固定路由；同名安装器现在只接收 `agentCtx` 并负责「模型已切换」提示行。旧调用
  仍能通过编译（第二个参数被忽略），但选择再也不会生效，且 agent-loop 会对
  `agent/request` 里改写 provider/model 的监听器直接抛错。现在按能力探测：出现
  `AgentModel` 的运行时用持久 API（创建时记录继承路由、`sidechat.selectModel` 后追加
  新选择），0.2.1 线仍走原耦合器。
- **继承发起会话的「下一步」模型**：`sidechat.inherit` / `sidechat.start` /
  `sidechat.summarize` 先读 `agent.model.current()`，再退回
  `session.requestHeader()` 与 agent options。0.2.2-alpha.3 起，主会话里刚切换的模型要
  等到下一次请求才进 request header，旧顺序会让紧接着新建的侧边聊天继承到旧模型。
- **开发依赖与锁文件升到 0.2.2-alpha.3**：19 个 `@deepseek-ai/dsh-*` devDependency、
  `cordis`（`4.0.6-alpha.2`）与 `schemastery`（`3.18.6-alpha.2`）对齐该运行时；
  `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 为每个 dsh 包追加
  `0.2.2-alpha.3`（保留旧版本条目，便于随时回切复验）。
- **floor 不变，仍为 `0.2.1-rc.1`**：0.2.2-alpha.3 的变更是可探测的加法式改造，代码在
  两条线上都能正确工作，因此不抬下限。按 AGENTS.md 的 floor 复验流程实测：切回
  `0.2.1-rc.1`（含 `cordis@4.0.3`／`schemastery@3.18.3`）后
  `pnpm typecheck` / `pnpm test`（24 通过、1 条 0.2.2 专属用例按能力跳过）/
  `pnpm build` 全绿，再切回 0.2.2-alpha.3 复归。
- **新增回归测试**：`scripts/compat.test.ts` 增加「0.2.2+ 通过 `agent.model.select` 记录
  选择、且不安装 `agent/request` 改写器」与「优先继承持久选择」两条；
  `scripts/model-selection-legacy.test.ts` 用 mock 的 0.2.1 形态 agent 包验证下限线仍
  收到二的参数耦合器。测试同时把 `DSH_HOME` 指到临时目录，跑测试不再重写真实的
  侧边聊天记录表。
- **验证**：`pnpm typecheck`、25 条测试、`pnpm build`（含对 0.2.2-alpha.3 真实 web shell
  的 `check-seed-exports` 与 `check-dsh-compat`）全绿；在 0.2.2-alpha.3 运行时上
  `evaluatePluginCompatibility` 返回 `undefined`（兼容），`readPluginMeta` 仍返回中英
  标题/描述与内联图标。
- **向前兼容落到工程手段**：peer 保持单一开区间、不设上界（已用真实 `dsh-app-boot` 实测
  0.2.2-rc.1 / 0.2.2 / 0.2.3-rc.1 / 0.3.0 / 1.0.0 / 2.0.0 全部 ACCEPT），运行期一律**能力探测**
  而不是比较版本号；客户端平台模块用构建期 `check-seed-exports` 与运行期
  `SidechatErrorBoundary`（面板与右侧栏各自兜底）双层保护，运行时比构建线新时降级显示
  提示而不是白屏。
- **新增 `pnpm verify:lines`**（`scripts/verify-dsh-lines.mjs`）：对当前开发线与 peer 下限线
  各切换清单跑一遍 install/typecheck/test/build，按各线自己的 manifest 对齐
  `cordis`/`schemastery`，完成后自动复原；`--dry-run` / `--lines` / `--runtime` /
  `--keep` 可选。CI 增加 `floor` job，每次 push 都验下限线。
- 验证：`pnpm verify:lines --runtime <DSH 安装根>` 两条线均 PASS；`pnpm typecheck`、25 条测试、
  `pnpm build` 全绿。
- **未改动但需留意**：0.2.2-alpha.3 新增原生文本交互面
  （`uiConversation.interactions` + `conversation.chat.text-interaction` 插槽，
  可选插件 `dsh-message-quotes` 用它做「引用」）。本插件的浮动「问侧边聊天」菜单
  仍走自己的 `selectionchange` 监听、不注册该面；同时装两者时选中文本会出现两个入口，
  属交互重叠而非故障。

# 0.5.0

对照 DSH **0.2.1-rc.1** 的 release notes 做的一轮兼容性修复。该版本改写了 `/api` 的
浏览器信任栅栏（`dsh-client-connection` 的 `api-request-trust`），本插件此前照抄的是
0.2.0 线的版本，因此需要跟进。

- **修复「非 loopback 部署下 `/sidechat/api` 全部 403」**：0.2.1-rc.1 起，fence 除了
  loopback 与声明的 `trustedHosts`，还接受**监听器自己的绑定 IP 字面量**（`--host 10.0.0.7`
  后用该地址访问）；0.2.0 线是把 LAN 字面量折进 `trustedHosts` 实现的。此前本插件只看
  authority 列表，`--host <LAN IP>` 场景下 DSH 自己的 `/api` 放行、侧边聊天却全被拒。
  现在按上游语义把绑定地址与监听协议一并传给 fence。
- **修复 `trustedHosts` 一直读成空数组**：旧代码按 `entry.options.name === 'connection'`
  匹配 Loader 行，而该行的 `name` 是 `@deepseek-ai/dsh-client-connection`（`connection`
  是 `id`）——匹配永远不命中，`--trusted-host` 因此从未生效。现在优先读
  `webStartup.trustedHosts`（0.2.1-rc.1 起 `/api` fence 的权威来源），并保留
  `connection` 行 config 作为 0.2.0 线的回退，两者取并集。
- **修复未求值的 `!!js` 配置让 fence 抛异常**：Loader 行的 `options.config` 保留原始节点
  （`trustedHosts: !!js ctx.webStartup.trustedHosts` 不会就地求值），旧代码把它当数组用，
  非 loopback 请求会在 `trustedHosts.some` 上抛 TypeError。现在只接受字符串数组。
- **Host/Origin 按监听协议归一化**：0.2.1-rc.1 支持 `--tls-cert`/`--tls-key`，默认端口要按
  实际服务的 scheme 剥离（HTTPS 监听下 `Host: app.internal` 与 `Origin: https://app.internal`
  归一化一致）。fence 行为现与上游逐条对齐，并新增 `scripts/trust-fence.test.ts`
  （6 条）与 3 条宿主侧集成测试覆盖绑定字面量、`webStartup`/`connection` 两个来源与
  `!!js` 节点。
- **适配 0.2.1-rc.1 的插件页元信息**：新版 `dsh-app-boot` 的 `readPluginMeta` 从
  `<包>/locale/<lang>.json`（`meta.title` / `meta.description`）与 `<包>/icon` 读取显示
  文本和图标。新增 `locale/en.json`、`locale/zh-hans.json` 与 `assets/icon.svg`，并在
  `package.json` 的 `exports` 中导出 `./icon` 与 `./locale/*`（`files` 同步）。
  已用真实运行时的 `readPluginMeta` 实测返回中英标题、描述与内联图标。
- **客户端防重复挂载**：0.2.1-rc.1 支持就地重载可替换插件（HMR），客户端 bundle 工厂可能
  在同一文档里再跑一次；挂载面板前先清掉上一次遗留的 `[data-dsh-side-chat]` 宿主节点。
- **下限上移到 `0.2.1-rc.1`**：所有 dsh peer 与 `dsh.plugin.json` 的 `engines.dsh` 统一为
  `>=0.2.1-rc.1`（按 AGENTS.md 规则 3：DSH 的破坏性变更迫使本插件改代码并重新发布时，
  floor 抬到该变更所在的最低版本）。开发依赖、锁文件与 CI 同步到 `0.2.1-rc.1`；
  `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 保留 0.2.0 两版条目，便于随时回切复验。
- 验证：`pnpm typecheck`、22 条测试、`pnpm build`（含对 0.2.1-rc.1 真实 web shell 的
  `check-seed-exports` 与 `check-dsh-compat`）全绿；另在本机 0.2.1-rc.1 运行时上实测
  `settings.get` / `sidechat.directory` / `sidechat.limits` / `sidechat.permissions` 与
  `evaluatePluginCompatibility` 判定兼容。

# 0.4.4

- **npm 上的 0.4.3 及更早版本在 DSH 0.2.0-rc.x 上装不上**：那些 tarball 里的 peer 仍是
  `^0.1.7-0`，会被 `dsh: installation rejected: Plugin dsh-side-chat-plus@0.4.3 is
  incompatible with dsh 0.2.0-rc.2` 拒装（安装随后回滚，profile 不会残留）。请使用
  **0.4.4 或更高版本**。
- **兼容性窗口改为开区间。** 所有 `@deepseek-ai/dsh*` peer 统一声明为 `>=0.2.0-rc.1`，
  `dsh.plugin.json` 的 `engines.dsh` 同步。此前提交里写的是 `^0.1.7-0`，而 DSH 用
  `semver.satisfies(runtime, range, { includePrerelease: true })` 校验 peer，
  caret 是闭区间（上界 `0.2.0`）：连 `0.2.0-rc.1` / `0.2.0-rc.2` 都会被判为不兼容。
  同 profile 的 `dsh-session-bridge@0.4.0` 正是因此被桌面版 0.2.0-rc.2
  拒装（`dsh: installation rejected: Plugin … is incompatible with dsh 0.2.0-rc.2`）。
  现在 `0.2.0-rc.1` 及之后的所有版本（含预发布）都会被接受。
- 开发依赖与 CI 从 `0.2.0-rc.1` 提到 `0.2.0-rc.2`，并用 DSH 自带的前置校验
  （`dsh-app-boot` 的 `evaluatePluginCompatibility`）在本仓库清单上实测：0.2.0-rc.2
  下判定为**兼容**。
- 新增 `scripts/check-dsh-compat.mjs`（`pnpm check:dsh`，并挂在 `pnpm build` 末尾）：
  强制每个 dsh peer 是单一开区间 `>=<floor>`、共用同一个 floor、与 `engines.dsh`
  一致，且 floor 不高于被测 DSH 运行时；`^`／精确锁定／上界／多 floor 都会让构建失败。
- 在 `>=0.2.0-rc.1` 下限上以同一份源码跑通 typecheck、13 条测试与构建（含对 0.2.0-rc.2
  真实 web shell 的冻结模块表校验），并在 0.2.0-rc.2 下复跑通过。
- 兼容性规则与验证步骤写入 [AGENTS.md](./AGENTS.md)；README/CI 注释中的 DSH 版本说明同步更新。

# 0.4.3

- 对照 DSH `0.1.7-rc.1` 做了一轮完整功能回归：宿主侧 `/sidechat/api` 的 start / followup / stop /
  history / list / state / commands / summarize / inject / attachment / selectModel /
  selectPermission / settings.get / settings.update / dispose 全部实测通过；「推理期间临时取消归档、
  本轮结束恢复归档」的门禁流程在 rc.1 上仍按要求工作（侧边会话不出现在会话列表）。
- 修复「右侧栏服务缺失时侧边聊天彻底不可用」：默认偏好是停靠新版右侧栏，但部署里没有
  `sidebarRight` / `sidebarRightTabs` 服务时，此前只写一条“已回退为浮动面板”的错误提示，既不注册
  停靠入口、也不渲染浮动面板——而提示本身就在面板里，用户什么也看不到。现在真的回退到经典浮动
  面板，提示只用于解释停靠偏好为何未生效。
- 修复「启动失败会留下幽灵侧边聊天」：`sidechat.start` 原先先创建并持久化侧边会话、再校验提示里的
  图片，图片被拒时既返回 500，又留下一个没有任何消息的侧边聊天（写入记录，之后还会被复用）。
  现在图片在创建会话之前处理，失败返回 400 `bad-image`，且不创建任何会话。
- `sidechat.history` 对不存在或已删除的侧边聊天返回 404 `not-found`，不再把这种正常的客户端缺席
  报成 500 `internal`。
- 开发依赖与 CI 对齐到 `0.1.7-rc.1`（此前 `0.1.7-alpha.1`）；typecheck、构建（含
  `check-seed-exports` 对真实 DSH 安装的校验）与测试均在 rc.1 类型下通过。
- 新增 3 条回归测试：图片被拒不留会话且 list 为空、history 返回 404、合法图片仍能正常启动。

# 0.4.2

- 0.4.1 被 CI 从「修复提交之前」的提交打包发布（tag 先指向旧提交、随后才被强制更新），因此 npm 上的 0.4.1
  **不含**设置 namespace 修复，设置页偏好读写仍然失效。0.4.2 是同一份修复的正式发布，修复内容见下一节。
  请使用 0.4.2 或更高版本。

# 0.4.1

- 修复「插件设置页偏好读写失效」的问题（0.4.1-alpha.1 引入）。此前插件从 `ctx.entry` 取自身 Loader entry id，
  但 Cordis 的受控 Context 对未声明的属性会直接抛错（`cannot get property "entry" without inject`），
  `ctx.inject(['settings'], …)` 回调在绑定设置服务前就中断，于是 `settings.get` 恒返回空值、
  `settings.update` 恒返回 503 `settings-rejected`，设置页里的偏好保存静默失败。
  现在改为从拥有该 fiber 的 entry 上取 namespace（`ctx.fiber.entry.options.id`，与官方 llm 插件一致），
  并以 `loader.locate(fiber)` 作为兜底。
- 已在真实的 Loader + config-editor + settings 组合中验证：`settings.describe()` 能列出本插件的 volatile 字段，
  `/sidechat/api/settings.get` 返回当前偏好与 revision，`settings.update` 能到达设置服务并带正确的 namespace。
- 新增 3 条设置 namespace 回归测试（fiber entry、裸挂载时降级为“偏好不可用但不报错”、loader 兜底）。

# 0.4.1-alpha.1

- 适配 DSH `0.1.7-alpha.1`，最低版本声明同步为 `^0.1.7-0`。
- 修复侧边聊天在 0.1.7 下“发出去没有任何回复”的问题：0.1.7 新增的 archived-session 门禁会对归档会话的
  `agent/pre-step` 直接返回 `reject`，整轮以 `blocked` 结束（不发请求）。现在改为“推理期间临时取消归档、
  本轮 settle 后重新归档”，既可继续正常回答，又保持默认隐藏（宿主创建的会话不占工作区记录，因此即使在这段
  窗口里也不会出现在左侧工作区，最多落在「未分组」）。
- “带回主会话”改用 V4 producer-owned source，保持与官方迁移旧消息后的身份一致，修复旧 `kind: plugin` 格式被拒绝的问题。
- 偏好通过插件导出的 volatile Config 和实际 Loader entry id 保存至当前 Profile，支持实时更新和修订冲突检查。
- 迁移 agent-preset-registry 依赖及新版 Regular 图标；侧栏优先使用公共 sidebarRightTabs 服务。
- 本地、CI、发布统一锁定新版依赖；新增 V3→V4 缺失轮次结束记录、历史过滤、上下文注入及设置回归测试。
- 官方侧边对话复用评估见 [方案说明](docs/official-sidebar-assessment.md)。本次保留现有聊天区，尚未替换成官方 Conversation。

旧设置服务的自定义 namespace 已取消。新版本设置归属于 Profile 中的插件条目；官方一次性导入无法映射旧自定义 namespace 时，需在插件设置页重新保存偏好。
