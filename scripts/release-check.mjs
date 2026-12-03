#!/usr/bin/env node
/**
 * release-check.mjs — 发布门禁：pack 一次、扫这个 tarball、发布同一个 tgz、registry 复扫
 * ---------------------------------------------------------------------------
 * 阶段与退出码见发布门禁契约（内部规范）。
 * 包级规则在 scripts/release.config.mjs；内容规则在 scripts/release.checks.config.mjs。
 *
 * 用法：
 *   node scripts/release-check.mjs               pack + 扫描（不发布）
 *   node scripts/release-check.mjs --publish     扫描通过后发布同一个 tarball
 *   node scripts/release-check.mjs --verify [v]  从 registry 下载同版本，复扫 + 安装 smoke
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createChecker } from '../dist/index.js'
import { release as releaseConfig } from './release.config.mjs'

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const RELEASE = path.join(ROOT, '.release')
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const NAME = PKG.name
const VERSION = PKG.version

class ReleaseError extends Error {
  constructor(message, code = 1) {
    super(message)
    this.code = code
  }
}

const isNetworkError = (text) => /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|network|503/i.test(text)

function run(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...options,
    })
  } catch (error) {
    const stderr = error.stderr ? String(error.stderr) : ''
    const stdout = error.stdout ? String(error.stdout) : ''
    throw new ReleaseError(
      `命令失败：${command} ${args.join(' ')}\n${stderr || stdout || error.message}`,
      isNetworkError(stderr + stdout) ? 2 : 1,
    )
  }
}

function reset(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
}

function listFiles(root, prefix = '') {
  const files = []
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...listFiles(path.join(root, entry.name), relative))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort((left, right) => left.localeCompare(right))
}

function readExceptions() {
  const file = path.join(ROOT, releaseConfig.exceptionsFile)
  if (!fs.existsSync(file)) return { list: [], errors: [] }

  const list = JSON.parse(fs.readFileSync(file, 'utf8'))
  const errors = []
  const today = new Date().toISOString().slice(0, 10)

  for (const item of list) {
    if (!item.rule || !item.file || !item.reason || !item.owner || !item.expires) {
      errors.push(`例外缺少字段：${JSON.stringify(item)}`)
      continue
    }
    if (item.expires < today) errors.push(`例外已过期：${item.rule} ${item.file}（${item.expires}）`)
  }

  return { list, errors }
}

function isExcepted(finding, list) {
  return list.some((item) => {
    if (item.rule !== '*' && item.rule !== finding.rule) return false
    if (item.file === '*') return true
    return item.file === finding.file
  })
}

function checkMeta(files, packageRoot) {
  const findings = []

  for (const file of releaseConfig.requiredFiles) {
    if (!files.includes(file)) {
      findings.push({ level: 'error', rule: 'required-file', file, message: `缺少必需文件：${file}` })
    }
  }

  for (const file of files) {
    for (const rule of releaseConfig.forbiddenFiles) {
      if (rule.pattern.test(file)) {
        findings.push({ level: 'error', rule: 'forbidden-file', file, message: rule.hint })
      }
    }
  }

  const packed = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
  if (packed.name !== NAME) {
    findings.push({ level: 'error', rule: 'package-name', file: 'package.json', message: `包名不一致：${packed.name}` })
  }
  if (packed.version !== VERSION) {
    findings.push({
      level: 'error',
      rule: 'package-version',
      file: 'package.json',
      message: `版本不一致：${packed.version}`,
    })
  }

  if (files.includes('CHANGELOG.md')) {
    const text = fs.readFileSync(path.join(packageRoot, 'CHANGELOG.md'), 'utf8')
    const heading = new RegExp(`^## ${VERSION.replace(/\./g, '\\.')}\\b`, 'm')
    if (!heading.test(text)) {
      findings.push({ level: 'error', rule: 'changelog', file: 'CHANGELOG.md', message: `缺少 ## ${VERSION} 条目` })
    }
  }

  if (files.length === 0) {
    findings.push({ level: 'error', rule: 'tarball', file: '.', message: 'tarball 为空' })
  }

  return findings
}

async function checkContent(packageRoot, files) {
  process.env.RELEASE_WORKSPACE = path.relative(ROOT, packageRoot).split(path.sep).join('/')
  const { default: checksConfig } = await import('./release.checks.config.mjs')
  const checker = await createChecker({ cwd: ROOT, config: checksConfig })
  const report = await checker.lintFiles(files)
  const { list, errors } = readExceptions()

  const findings = errors.map((message) => ({
    level: 'error',
    rule: 'exception',
    file: releaseConfig.exceptionsFile,
    message,
  }))

  for (const result of report.results) {
    for (const message of result.messages) {
      const finding = {
        level: message.severity === 2 ? 'error' : 'warn',
        rule: message.ruleId,
        file: result.filePath,
        line: message.line,
        message: message.message,
      }
      if (!isExcepted(finding, list)) findings.push(finding)
    }
  }

  return findings
}

function printReport(report) {
  const errors = report.findings.filter((finding) => finding.level === 'error')
  const warnings = report.findings.filter((finding) => finding.level === 'warn')

  console.log(`\n${report.name}@${report.version} · ${report.files} files · ${report.tarball}`)
  for (const finding of report.findings) {
    const where = finding.line ? `${finding.file}:${finding.line}` : finding.file
    console.log(`${finding.level === 'error' ? '✗' : '!'} ${where} [${finding.rule}] ${finding.message}`)
  }
  console.log(`\n${errors.length ? '✗' : '✓'} ${errors.length} error / ${warnings.length} warning`)
}

async function scan(packageRoot, tarball) {
  const files = listFiles(packageRoot)
  const findings = [...checkMeta(files, packageRoot), ...(await checkContent(packageRoot, files))]
  const report = {
    name: NAME,
    version: VERSION,
    tarball: path.relative(ROOT, tarball),
    files: files.length,
    findings,
  }
  fs.writeFileSync(path.join(RELEASE, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  printReport(report)
  return findings.some((finding) => finding.level === 'error') ? 1 : 0
}

async function prepare() {
  const dryRun = process.argv.includes('--dry-run')
  if (!dryRun && PKG.private === true) throw new ReleaseError('package.json 标记 private，拒绝发布')
  if (!dryRun && (!Array.isArray(PKG.files) || PKG.files.length === 0)) {
    throw new ReleaseError('package.json files[] 为空，拒绝发布')
  }

  reset(RELEASE)
  const raw = run('npm', ['pack', '--json', '--pack-destination', RELEASE])
  const info = JSON.parse(raw.slice(raw.indexOf('[')))[0]
  const tarball = path.join(RELEASE, info.filename)

  const unpacked = path.join(RELEASE, 'unpacked')
  reset(unpacked)
  run('tar', ['-xzf', tarball, '-C', unpacked])

  const code = await scan(path.join(unpacked, 'package'), tarball)
  if (code !== 0) return code
  fs.writeFileSync(path.join(RELEASE, 'tarball.txt'), `${tarball}\n`)
  return 0
}

async function publish() {
  if (process.argv.includes('--dry-run')) {
    throw new ReleaseError('--dry-run 不能与 --publish 同时使用')
  }
  const code = await prepare()
  if (code !== 0) return code

  const tarball = fs.readFileSync(path.join(RELEASE, 'tarball.txt'), 'utf8').trim()
  const args = ['publish', tarball, '--access', 'public']
  if (process.env.GITHUB_ACTIONS === 'true') args.push('--provenance')
  run('npm', args, { stdio: 'inherit' })
  console.log(`✓ 已发布 ${NAME}@${VERSION}（tarball：${path.relative(ROOT, tarball)}）`)
  return 0
}

async function verify(version) {
  const dir = path.join(RELEASE, 'verify')
  reset(dir)

  const raw = run('npm', ['pack', `${NAME}@${version}`, '--json', '--pack-destination', dir])
  const info = JSON.parse(raw.slice(raw.indexOf('[')))[0]
  const tarball = path.join(dir, info.filename)

  const unpacked = path.join(dir, 'unpacked')
  reset(unpacked)
  run('tar', ['-xzf', tarball, '-C', unpacked])

  const code = await scan(path.join(unpacked, 'package'), tarball)
  if (code !== 0) return code

  const smoke = path.join(dir, 'smoke')
  fs.mkdirSync(smoke, { recursive: true })
  run('npm', ['init', '-y'], { cwd: smoke })
  run('npm', ['install', '--no-audit', '--no-fund', tarball], { cwd: smoke })
  run(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import(${JSON.stringify(NAME)}).then((m) => { if (!m || Object.keys(m).length === 0) process.exit(1) })`,
    ],
    { cwd: smoke },
  )

  console.log(`✓ registry 验证通过：${NAME}@${version}`)
  return 0
}

async function main() {
  const args = process.argv.slice(2)
  const verifyIndex = args.indexOf('--verify')
  if (verifyIndex >= 0) {
    const version = args[verifyIndex + 1] && !args[verifyIndex + 1].startsWith('--') ? args[verifyIndex + 1] : VERSION
    return verify(version)
  }
  return args.includes('--publish') ? publish() : prepare()
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = error instanceof ReleaseError ? error.code : 1
  })
