import { describe, expect, it } from 'vite-plus/test'
import { runCli, type CliIo } from '../src/cli-run.ts'

const collect = (): { io: CliIo; out: string[] } => {
  const out: string[] = []
  return { io: { cwd: process.cwd(), out: (line) => out.push(line), err: () => {} }, out }
}

const helpText = async (argv: string[]): Promise<string> => {
  const { io, out } = collect()
  expect(await runCli(argv, io)).toBe(0)
  return out.join('\n')
}

describe('checks · 帮助', () => {
  it('全局帮助列出命令、摘要、顶层选项与退出码', async () => {
    const text = await helpText(['--help'])
    expect(text).toContain('ultime-checks [command] [files...] [options]')
    expect(text).toContain('命令：')
    expect(text).toContain('运行检查（默认命令）')
    expect(text).toContain('选项：')
    expect(text).toContain('--config <path>')
    expect(text).toContain('--format <format>')
    expect(text).toContain('退出码：0 通过')
  })

  it('run 帮助给出参数说明、默认值与示例', async () => {
    const text = await helpText(['run', '--help'])
    expect(text).toContain('ultime-checks run [files...] [options]')
    expect(text).toContain('参数：')
    expect(text).toContain('--format <format>')
    expect(text).toContain('默认 text')
    expect(text).toContain('可选：text / json / sarif / github')
    expect(text).toContain('示例：')
    expect(text).toContain('ultime-checks --changed')
  })

  it('explain 帮助保留用法与示例', async () => {
    const text = await helpText(['explain', '--help'])
    expect(text).toContain('ultime-checks explain <rule>')
    expect(text).toContain('示例：')
    expect(text).toContain('ultime-checks explain imports')
  })

  it('help 子命令与 --help 输出一致', async () => {
    expect(await helpText(['help'])).toBe(await helpText(['--help']))
  })

  it('帮助行不带尾随空格', async () => {
    const text = await helpText(['--help'])
    expect(text.split('\n').filter((line) => line !== line.trimEnd())).toEqual([])
  })
})
