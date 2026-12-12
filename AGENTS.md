# AGENTS.md — @ultime/checks

> 给在本仓库工作的 AI 与协作者：入口、可写 / 只读、红线与验收。
> 适用版本：0.8.x

## 先读

1. [`README.md`](./README.md) — 用法与边界。
2. [`USAGE.md`](./USAGE.md) — 配置、CLI、输出、基线、Node API 与 CI 的完整说明。
3. [`rules/README.md`](./rules/README.md) — 本包开发规范。
4. [`docs/rules/`](./docs/rules) — 每条规则的判据与示例。
5. [`rules/release.md`](./rules/release.md) — 发布前内容边界、版本、产物与检查清单。
6. 迁移计划与启用集不在本包维护；本包只保留规则与实现。

## 可写 / 只读

| 路径 | 条件 |
|---|---|
| `src/**` | 规则与 CLI / API 实现；改动必须带测试 |
| `tests/**` | 与实现同批；夹具与期望先于实现 |
| `docs/rules/**` | 规则行为变化时同步 |
| `package.json` / `vite.config.ts` | 工具链变更；`dependencies` 只允许内部 `@ultime/cli` |

只读：`dist/**`、`node_modules/**`。

## 红线

- **测试先行**：先写夹具与期望，再写实现；不许改期望迁就实现。
- **阶段 review**：每个阶段完成先 review，P0 / P1 修完再继续；节点与判定见「流程」。
- **零第三方运行时依赖**：`dependencies` 只允许内部 `@ultime/cli`；产物不 import `vite-plus` / `eslint` / `oxlint`。
- **规则 ID 稳定**：内置 `checks/<rule>`；外部规则 `<owner>/<name>`；Finding 的 `file` 用 posix 相对路径。
- **不发布构建工具插件**：Vite / Rollup / Rspack / Webpack 插件由使用者自己写。
- **不静默跳过**：无法解析、规则崩溃、超时都要可见。
- **内容边界**：先按本包定位与受众审内容；发布物不含内部路径 / 内部包名 / 路线图 / 未发布内容 / 其它产品名。
- **只写做什么**：README / DESIGN / features / usage 只写负责范围与归属，不写「不做」清单；没写即不做。
- **代码优先自描述**：注释只补充非显然原因、约束与平台差异，不写流程、日期、内部路径或变更日志。

## 流程

- 分支与合并：一个主题一个分支；合并前 rebase 到 `main`，合并后删除分支。
- review：计划定案、提交前、发布后各一次；交给独立 reviewer（可由子 agent 担任），作者逐条判断真问题与误报，不盲从；结论写入 PR 或 `CHANGELOG`。
- 版本与发布：包版本、tag 与 `CHANGELOG` 一致，tag 指向 `main`，由 CI 发布；发布前检查见 [`rules/release.md`](./rules/release.md)。

## 验证

```bash
pnpm check
pnpm test
pnpm build
```
