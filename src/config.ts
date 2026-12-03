import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { matchGlob } from './glob'
import { resolveRuleId } from './rule-id'
import type { ChecksConfig, Rule, RuleConfig, Severity } from './types'

export type ErrorCode = 'CONFIG' | 'CONFIG_FIELD' | 'CONFIG_RULE' | 'CONFIG_OPTION' | 'USAGE' | 'RULE'

export class ChecksError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
    /** 出错的字段路径，例如 `rules[0].options`；文件级错误为空。 */
    readonly path?: string,
  ) {
    super(message)
    this.name = 'ChecksError'
  }
}

export const defineConfig = <T extends ChecksConfig>(config: T): T => config

const SEVERITIES = new Set<Severity>(['error', 'warn'])

const CONFIG_KEYS = ['$schema', 'workspace', 'roots', 'ignore', 'baseline', 'rules', 'overrides'] as const
const RULE_KEYS = ['use', 'severity', 'options', 'timeout'] as const
const OVERRIDE_KEYS = ['files', 'rules'] as const

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 外部规则对象的最小形状；未知字段不参与校验。 */
const isRule = (value: unknown): value is Rule => {
  if (!isObject(value)) return false
  if (typeof value.name !== 'string' || value.name.length === 0) return false
  if (typeof value.description !== 'string') return false
  if (typeof value.run !== 'function') return false
  if (value.id !== undefined && (typeof value.id !== 'string' || value.id.length === 0)) return false
  if (
    value.optionKeys !== undefined &&
    (!Array.isArray(value.optionKeys) || value.optionKeys.some((key) => typeof key !== 'string'))
  ) {
    return false
  }
  return true
}

const fieldPath = (parent: string, key: string): string => (parent ? `${parent}.${key}` : key)

/** 未知字段直接报错，不静默忽略。 */
function assertKnownKeys(value: Record<string, unknown>, allowed: readonly string[], parent: string): void {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue
    const field = fieldPath(parent, key)
    throw new ChecksError(`未知字段：${field}（可用：${allowed.join(' / ')}）`, 'CONFIG_FIELD', field)
  }
}

function assertStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ChecksError(`${field} 必须是字符串数组`, 'CONFIG_FIELD', field)
  }
  return value as string[]
}

function assertString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ChecksError(`${field} 必须是非空字符串`, 'CONFIG_FIELD', field)
  }
  return value
}

function assertRule(input: unknown, field: string): RuleConfig {
  if (!isObject(input)) throw new ChecksError(`${field} 必须是对象`, 'CONFIG_FIELD', field)
  assertKnownKeys(input, RULE_KEYS, field)

  const rule = input as Record<string, unknown>
  if (typeof rule.use === 'string') {
    if (rule.use.length === 0) {
      throw new ChecksError(`${field}.use 必须是非空字符串`, 'CONFIG_FIELD', `${field}.use`)
    }
  } else if (!isRule(rule.use)) {
    throw new ChecksError(`${field}.use 必须是内置规则名或 Rule 对象`, 'CONFIG_FIELD', `${field}.use`)
  } else if (!rule.use.id || !rule.use.id.includes('/') || rule.use.id.startsWith('checks/')) {
    throw new ChecksError(
      `${field}.use.id 必须是带命名空间的规则 ID（如 core/tokens）`,
      'CONFIG_FIELD',
      `${field}.use.id`,
    )
  }
  if (rule.severity !== undefined && !SEVERITIES.has(rule.severity as Severity)) {
    throw new ChecksError(`${field}.severity 只能是 error / warn`, 'CONFIG_FIELD', `${field}.severity`)
  }
  if (rule.options !== undefined && !isObject(rule.options)) {
    throw new ChecksError(`${field}.options 必须是对象`, 'CONFIG_FIELD', `${field}.options`)
  }
  if (rule.timeout !== undefined && (typeof rule.timeout !== 'number' || rule.timeout <= 0)) {
    throw new ChecksError(`${field}.timeout 必须是正数`, 'CONFIG_FIELD', `${field}.timeout`)
  }
  return input as unknown as RuleConfig
}

export function validateConfig(input: unknown): ChecksConfig {
  if (!isObject(input)) throw new ChecksError('配置必须是对象', 'CONFIG_FIELD')

  assertKnownKeys(input, CONFIG_KEYS, '')

  if (input.$schema !== undefined && typeof input.$schema !== 'string') {
    throw new ChecksError('$schema 必须是字符串', 'CONFIG_FIELD', '$schema')
  }

  const workspace = assertString(input.workspace, 'workspace')
  const baseline = assertString(input.baseline, 'baseline')
  const roots = assertStringArray(input.roots, 'roots')
  const ignore = assertStringArray(input.ignore, 'ignore')

  const rules =
    input.rules === undefined
      ? []
      : Array.isArray(input.rules)
        ? input.rules.map((rule, index) => assertRule(rule, `rules[${index}]`))
        : (() => {
            throw new ChecksError('rules 必须是数组', 'CONFIG_FIELD', 'rules')
          })()

  const normalizedOverrides: ChecksConfig['overrides'] = Array.isArray(input.overrides)
    ? input.overrides.map((entry, index) => {
        const field = `overrides[${index}]`
        if (!isObject(entry)) throw new ChecksError(`${field} 必须是对象`, 'CONFIG_FIELD', field)
        assertKnownKeys(entry, OVERRIDE_KEYS, field)

        const files = assertStringArray(entry.files, `${field}.files`)
        if (!files || files.length === 0) {
          throw new ChecksError(`${field}.files 不能为空`, 'CONFIG_FIELD', `${field}.files`)
        }
        const rules = Array.isArray(entry.rules)
          ? entry.rules.map((rule, ruleIndex) => assertRule(rule, `${field}.rules[${ruleIndex}]`))
          : (() => {
              throw new ChecksError(`${field}.rules 必须是数组`, 'CONFIG_FIELD', `${field}.rules`)
            })()
        return { files, rules }
      })
    : undefined

  return {
    ...(workspace ? { workspace } : {}),
    ...(roots ? { roots } : {}),
    ...(ignore ? { ignore } : {}),
    ...(baseline ? { baseline } : {}),
    rules,
    ...(normalizedOverrides ? { overrides: normalizedOverrides } : {}),
  }
}

/**
 * 解析 workspace 根：配置写了 `workspace` 就以它为检测根，否则沿用 cwd。
 * roots / ignore / overrides / baseline 与结果路径都相对这个根。
 */
export function resolveWorkspaceRoot(cwd: string, config: ChecksConfig): string {
  if (config.workspace === undefined) return cwd

  const root = path.resolve(cwd, config.workspace)
  let stat: fs.Stats
  try {
    stat = fs.statSync(root)
  } catch {
    throw new ChecksError(`workspace 目录不存在：${config.workspace}`, 'CONFIG_FIELD', 'workspace')
  }
  if (!stat.isDirectory()) {
    throw new ChecksError(`workspace 必须是目录：${config.workspace}`, 'CONFIG_FIELD', 'workspace')
  }
  return root
}

/** 目录内自动发现顺序；同时存在多个时直接报错，不静默取舍。 */
export const CONFIG_FILES = ['checks.config.jsonc', 'checks.config.json', 'checks.config.mjs'] as const

export function findConfigFile(cwd: string): string {
  const found = CONFIG_FILES.map((name) => path.join(cwd, name)).filter((file) => fs.existsSync(file))
  if (found.length > 1) {
    const names = found.map((file) => path.basename(file)).join(' / ')
    throw new ChecksError(`同一目录存在多个配置文件：${names}；只保留一个，或用 --config 指定`, 'CONFIG')
  }
  if (found.length === 0) {
    throw new ChecksError(`找不到配置文件：${CONFIG_FILES.join(' / ')}（在 ${cwd}）`, 'CONFIG')
  }
  return found[0]!
}

/** 去掉 JSONC 注释：字符串内的 `//` 与 `/*` 保持原样，位置用等长空白占位以便报行列。 */
function stripJsonComments(text: string): string {
  let out = ''
  let index = 0
  let inString = false
  let escaped = false

  while (index < text.length) {
    const char = text[index]!
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      index += 1
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') {
        out += ' '
        index += 1
      }
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      out += '  '
      index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        out += text[index] === '\n' ? '\n' : ' '
        index += 1
      }
      if (index < text.length) {
        out += '  '
        index += 2
      }
      continue
    }
    out += char
    index += 1
  }

  return out
}

function locationOf(text: string, position: number): string {
  const before = text.slice(0, position)
  const line = before.split('\n').length
  const column = position - before.lastIndexOf('\n')
  return `第 ${line} 行第 ${column} 列`
}

/**
 * JSON.parse 在部分 Node 版本不给位置；失败时再扫一遍定位出错下标。
 * 只在报错路径运行，结果仅用于文案。
 */
function invalidJsonPosition(text: string): number | undefined {
  let index = 0
  const fail = (): never => {
    throw index
  }
  const whitespace = (): void => {
    while (index < text.length && ' \t\n\r'.includes(text[index]!)) index += 1
  }
  const literal = (word: string): void => {
    if (text.startsWith(word, index)) index += word.length
    else fail()
  }
  const string = (): void => {
    index += 1
    while (index < text.length) {
      const char = text[index]!
      if (char === '"') {
        index += 1
        return
      }
      if (char === '\\') {
        index += 1
        const escape = text[index]
        if (escape === undefined) fail()
        if ('"\\/bfnrt'.includes(escape)) {
          index += 1
          continue
        }
        if (escape === 'u') {
          index += 1
          for (let digit = 0; digit < 4; digit += 1) {
            if (!/[0-9a-fA-F]/.test(text[index] ?? '')) fail()
            index += 1
          }
          continue
        }
        fail()
      }
      if (char === '\n' || char === '\r') fail()
      index += 1
    }
    fail()
  }
  const number = (): void => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index))
    if (!match) throw index
    index += match[0].length
  }
  const object = (): void => {
    index += 1
    whitespace()
    if (text[index] === '}') {
      index += 1
      return
    }
    for (;;) {
      whitespace()
      if (text[index] !== '"') fail()
      string()
      whitespace()
      if (text[index] !== ':') fail()
      index += 1
      value()
      whitespace()
      if (text[index] === ',') {
        index += 1
        continue
      }
      if (text[index] === '}') {
        index += 1
        return
      }
      fail()
    }
  }
  const array = (): void => {
    index += 1
    whitespace()
    if (text[index] === ']') {
      index += 1
      return
    }
    for (;;) {
      value()
      whitespace()
      if (text[index] === ',') {
        index += 1
        continue
      }
      if (text[index] === ']') {
        index += 1
        return
      }
      fail()
    }
  }
  const value = (): void => {
    whitespace()
    const char = text[index]
    if (char === '{') return object()
    if (char === '[') return array()
    if (char === '"') return string()
    if (char === 't') return literal('true')
    if (char === 'f') return literal('false')
    if (char === 'n') return literal('null')
    if (char === '-' || (char !== undefined && /[0-9]/.test(char))) return number()
    fail()
  }

  try {
    value()
    whitespace()
    return index === text.length ? undefined : index
  } catch (position) {
    return typeof position === 'number' ? position : undefined
  }
}

function parseJsonConfig(file: string, text: string): unknown {
  const body = stripJsonComments(text)
  try {
    return JSON.parse(body)
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    const message = raw.replace(/,?\s*"[\s\S]*"\s*is not valid JSON$/, '').replace(/\s*in JSON at position.*$/, '')
    const reported = Number(/position (\d+)/.exec(raw)?.[1] ?? Number.NaN)
    const position = Number.isFinite(reported) ? reported : invalidJsonPosition(body)
    const where = position === undefined ? '' : `（${locationOf(body, position)}）`
    throw new ChecksError(`${path.basename(file)} 不是合法 JSON：${message}${where}`, 'CONFIG')
  }
}

/** JSON 不引用模块：`use` 只能是内置规则名，外部规则留在 mjs。 */
function assertJsonUses(input: unknown): void {
  const config = input as { rules?: unknown; overrides?: unknown }
  const groups: Array<{ rules: unknown; prefix: string }> = [{ rules: config.rules, prefix: 'rules' }]
  if (Array.isArray(config.overrides)) {
    config.overrides.forEach((entry, index) => {
      groups.push({ rules: (entry as { rules?: unknown } | null)?.rules, prefix: `overrides[${index}].rules` })
    })
  }

  for (const group of groups) {
    if (!Array.isArray(group.rules)) continue
    group.rules.forEach((rule, index) => {
      const use = (rule as { use?: unknown } | null)?.use
      if (use !== null && typeof use === 'object') {
        throw new ChecksError(
          'JSON 配置的 use 只能是内置规则名；外部规则请用 .mjs',
          'CONFIG_FIELD',
          `${group.prefix}[${index}].use`,
        )
      }
    })
  }
}

export async function loadConfig(options: { cwd: string; config?: string | ChecksConfig }): Promise<ChecksConfig> {
  if (options.config && typeof options.config === 'object') return validateConfig(options.config)

  const file = options.config ? path.resolve(options.cwd, options.config) : findConfigFile(options.cwd)
  if (!fs.existsSync(file)) {
    throw new ChecksError(`找不到配置文件：${path.relative(options.cwd, file) || file}`, 'CONFIG')
  }

  const extension = path.extname(file).toLowerCase()
  if (extension === '.json' || extension === '.jsonc') {
    const parsed = parseJsonConfig(file, fs.readFileSync(file, 'utf8'))
    assertJsonUses(parsed)
    return validateConfig(parsed)
  }

  const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
  return validateConfig(module.default)
}

/** 规则实例 + 它在配置里的路径；路径用于诊断定位。 */
export interface SourcedRuleConfig {
  config: RuleConfig
  path: string
}

/** 先取基础规则，再用命中的 overrides 覆盖同名规则。 */
export function rulesForFile(config: ChecksConfig, file: string): SourcedRuleConfig[] {
  const entries: SourcedRuleConfig[] = (config.rules ?? []).map((rule, index) => ({
    config: { ...rule },
    path: `rules[${index}]`,
  }))

  for (const [overrideIndex, override] of (config.overrides ?? []).entries()) {
    if (!override.files.some((pattern) => matchGlob(pattern, file))) continue

    for (const [ruleIndex, rule] of override.rules.entries()) {
      const path = `overrides[${overrideIndex}].rules[${ruleIndex}]`
      const index = entries.findIndex((entry) => resolveRuleId(entry.config.use) === resolveRuleId(rule.use))
      if (index === -1) {
        entries.push({ config: { ...rule }, path })
        continue
      }

      const base = entries[index]!
      entries[index] = {
        config: {
          ...base.config,
          ...rule,
          options: { ...base.config.options, ...rule.options },
        },
        /* override 改了 options 才把来源记到它；只改 severity 时仍指基础规则 */
        path: rule.options === undefined ? base.path : path,
      }
    }
  }

  return entries
}
