'use strict'

// 只处理本次生成的日报 XML 正文，不重新序列化标签、链接、代码与证据定位。
const PROTECTED = /<(code|pre)\b[^>]*>[\s\S]*?<\/\1>|<[^>]+>|`[^`\n]*`|https?:\/\/[^\s<>，。；！？）]+|(?:[\w.-]+\/)*[\w.-]+\.\w+:\d+|&(?:\w+|#\d+|#x[\da-f]+);/giu
const CHINESE = /[\p{Script=Han}，。！？；：（）“”「」、《》]/u
const MARKS = { ',': '，', '.': '。', ':': '：', ';': '；', '?': '？', '!': '！' }
function normalize(text) {
  const quoted = text.replace(/"([^"\n]*)"/gu, (all, inside) => CHINESE.test(inside) ? `“${inside}”` : all)
  const paired = quoted.replace(/\(([^()\n]*)\)/gu, (all, inside, pos) => {
    const near = (quoted[pos - 1] || '') + inside + (quoted[pos + all.length] || '')
    return CHINESE.test(near) ? `（${inside}）` : all
  })
  return paired.replace(/[,.:;?!]/gu, (mark, pos) => {
    const near = (paired[pos - 1] || '') + (paired[pos + 1] || '')
    return CHINESE.test(near) ? MARKS[mark] : mark
  })
}
function normalizeReport(xml) {
  let result = ''
  let offset = 0
  for (const match of xml.matchAll(PROTECTED)) {
    result += normalize(xml.slice(offset, match.index)) + match[0]
    offset = match.index + match[0].length
  }
  return result + normalize(xml.slice(offset))
}
if (require.main === module) {
  const fs = require('node:fs')
  process.stdout.write(normalizeReport(fs.readFileSync(0, 'utf8')))
}
module.exports = { normalizeReport }
