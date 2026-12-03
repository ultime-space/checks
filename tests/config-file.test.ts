import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createChecker } from '../src/index.ts'
import { runCli, type CliIo } from '../src/cli-run.ts'

const temps: string[] = []

const tempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-config-file-'))
  temps.push(dir)
  return dir
}

const collector = (cwd: string): { io: CliIo; out: string[]; err: string[] } => {
  const out: string[] = []
  const err: string[] = []
  return { io: { cwd, out: (line) => out.push(line), err: (line) => err.push(line) }, out, err }
}

const write = (dir: string, name: string, content: string): void => {
  fs.writeFileSync(path.join(dir, name), content)
}

const TEXT_CONFIG = {
  roots: ['.'],
  rules: [{ use: 'text', options: { include: 'comments', deny: ['内部'] } }],
}

afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('静态配置 · 发现', () => {
  it('无 --config 时自动加载 checks.config.json', async () => {
    const dir = tempDir()
    write(dir, 'a.ts', '// 内部\n')
    write(dir, 'checks.config.json', JSON.stringify(TEXT_CONFIG))

    const { io, out } = collector(dir)
    expect(await runCli([], io)).toBe(1)
    expect(out.join('\n')).toContain('a.ts')
  })

  it('只有一个 jsonc 时加载并支持注释', async () => {
    const dir = tempDir()
    write(dir, 'a.ts', '// 内部\n')
    write(
      dir,
      'checks.config.jsonc',
      `{
  // 行注释
  "roots": ["."],
  /* 块注释 */
  "rules": [{ "use": "text", "options": { "include": "comments", "deny": ["内部"] } }]
}
`,
    )

    const { io, out } = collector(dir)
    expect(await runCli([], io)).toBe(1)
    expect(out.join('\n')).toContain('a.ts')
  })

  it('多个配置文件同时存在时报错并列出文件', async () => {
    const dir = tempDir()
    write(dir, 'checks.config.json', JSON.stringify(TEXT_CONFIG))
    write(dir, 'checks.config.mjs', "export default { roots: ['.'], rules: [] }\n")

    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('checks.config.json')
    expect(err.join('\n')).toContain('checks.config.mjs')
  })

  it('找不到配置文件时列出默认可发现的文件名', async () => {
    const dir = tempDir()
    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('checks.config.jsonc')
    expect(err.join('\n')).toContain('checks.config.json')
    expect(err.join('\n')).toContain('checks.config.mjs')
  })

  it('--config 可指向任意文件名的 JSON', async () => {
    const dir = tempDir()
    write(dir, 'a.ts', '// 内部\n')
    write(dir, 'custom.checks.json', JSON.stringify(TEXT_CONFIG))

    const { io, out } = collector(dir)
    expect(await runCli(['--config', 'custom.checks.json'], io)).toBe(1)
    expect(out.join('\n')).toContain('a.ts')
  })
})

describe('静态配置 · 校验', () => {
  it('JSON 里写外部 Rule 对象报 CONFIG_FIELD 并指向 rules[0].use', async () => {
    const dir = tempDir()
    write(dir, 'checks.config.json', JSON.stringify({ rules: [{ use: { name: 'demo' } }] }))

    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('CONFIG_FIELD')
    expect(err.join('\n')).toContain('rules[0].use')
    expect(err.join('\n')).toContain('.mjs')
  })

  it('JSON 语法错误带文件与行列', async () => {
    const dir = tempDir()
    write(dir, 'checks.config.json', '{\n  "roots": [ },\n}\n')

    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('checks.config.json')
    expect(err.join('\n')).toMatch(/第 \d+ 行第 \d+ 列/)
  })

  it('JSONC 不支持尾逗号', async () => {
    const dir = tempDir()
    write(dir, 'checks.config.jsonc', '{ "roots": [".",], "rules": [] }')

    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('checks.config.jsonc')
  })

  it('未知字段与 mjs 走同一份校验', async () => {
    const dir = tempDir()
    write(dir, 'checks.config.json', JSON.stringify({ roots: ['.'], rootz: ['src'] }))

    const { io, err } = collector(dir)
    expect(await runCli([], io)).toBe(2)
    expect(err.join('\n')).toContain('rootz')
  })
})

describe('静态配置 · Node API', () => {
  it('config 传 JSON 路径与 CLI 结果一致', async () => {
    const dir = tempDir()
    write(dir, 'a.ts', '// 内部\n')
    write(dir, 'checks.config.json', JSON.stringify(TEXT_CONFIG))

    const checker = await createChecker({ cwd: dir, config: 'checks.config.json' })
    const report = await checker.lintFiles(['a.ts'])
    expect(report.errorCount).toBe(1)
    expect(report.results[0]?.filePath).toBe('a.ts')
  })
})
