import fs from 'node:fs'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const ownPackage = pkg.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export default {
  workspace: process.env.RELEASE_WORKSPACE ?? '.release/unpacked/package',
  rules: [
    {
      use: 'text',
      severity: 'error',
      options: {
        include: 'all',
        accept: [ownPackage],
        deny: ['packages/(core|cli|studio|checks|drafter|kit)', '\\.trae/', '/Users/', '\\b(drafter|viewer|kit)\\b'],
      },
    },
    {
      use: 'docs',
      severity: 'error',
      options: {
        roots: ['.'],
        extraFiles: [],
        generated: ['**/*.md'],
        orphanAllow: ['**/*.md'],
        anchors: 'warn',
      },
    },
  ],
}
