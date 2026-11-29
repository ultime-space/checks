# 发布前检查

> 定位：checks 对外发布前的唯一检查清单；先读本包 README / AGENTS 与包定位。
> 状态：现行（2026-11-30）。
> 关系：开发与测试见 [development](./development.md)；规则约定见 [rules](./rules.md)。

## 一、先定位

- 本包负责：规则执行、报告、基线、抑制与退出码。
- 代码风格、类型检查、构建打包与自动修复由其它工具负责。
- 新增规则或选项逐项核对：是否越出本包定位；是否有真实消费者；是否出现第二套机制。

## 二、对外内容

- 对外发布物只写做什么与归属；不写「不做」清单，没写即不做。
- 不含内部目录 / 内部路径 / 内部包名 / 路线图 / 未发布内容 / 其它产品名。
- 公开文档只写当前可用能力，不写计划、进度或内部决策。
- 代码注释只补充非显然原因、约束与平台差异，不写流程、日期、内部路径或变更日志。
- `CHANGELOG` 只写本产品；版本条目正文不重复日期。

## 三、版本与产物

- [ ] `package.json` 版本、tag 与 `CHANGELOG.md` 一致；版本未占用
- [ ] `npm pack --dry-run` 只含发布文件；`tests/`、`scripts/`、`rules/`、`AGENTS.md` 与构建配置不进包
- [ ] `docs/rules/` 随包发布，规则行为变化与文档同批
- [ ] `llms.txt` / `SKILLS.md` 的能力表与 `exports` 对齐

## 四、本包检查

- [ ] `pnpm check`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `npm pack --dry-run` 核对 tarball 与 `bin` / `exports`
- [ ] 新增或变更规则：夹具先红后绿，规则文档与 `docs/rules` 同步

## 五、发布后

- [ ] tag / CI 发布成功；安装验证 `ultime-checks` 入口与版本
- [ ] 清理过渡标记、旧路径与未发布版本戳；review README、`llms.txt`、`SKILLS.md` 与 AGENTS
