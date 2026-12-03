/**
 * 发布门禁的包级规则：各包只改这一份。
 * 阶段、退出码与例外格式由根仓 package-release §九统一定义。
 */
export const release = {
  requiredFiles: ['README.md', 'LICENSE', 'CHANGELOG.md'],
  forbiddenFiles: [
    { pattern: /^(tests?|evals?|scripts|rules|tooling)\//, hint: '开发目录不随包发布' },
    { pattern: /^(AGENTS\.md|release-exceptions\.json)$/i, hint: '仓库文件不随包发布' },
    { pattern: /(^|\/)(node_modules|\.git|\.trae|\.vscode|\.idea)\//, hint: '工具目录不随包发布' },
    { pattern: /\.(env|pem|key|p12|pfx)$/i, hint: '密钥文件不随包发布' },
  ],
  exceptionsFile: 'release-exceptions.json',
}
