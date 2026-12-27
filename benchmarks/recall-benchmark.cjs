#!/usr/bin/env node
'use strict'

/**
 * Agent Memory — Public Anti-Hallucination & Precision Recall Benchmark
 *
 * Evaluates local SQLite FTS5 retrieval across 5 categories:
 *   1. Bilingual Natural Language Recall (Chinese & English, single & multi-term)
 *   2. Facet, Unit & Exception Precision (ms/min/TTL/error codes/exceptions/multi-branch)
 *   3. Anti-Hallucination: Unrelated & Filler Rejection (must return 0)
 *   4. Anti-Hallucination: Missing-Attribute & Facet-Hijack Resistance (must return 0)
 *   5. Strict Project Isolation (zero cross-project leakage)
 *
 * Usage:
 *   node benchmarks/recall-benchmark.cjs [--json | --markdown]
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { performance } = require('node:perf_hooks')
const { recall } = require('../scripts/retrieval.cjs')

function makeEntry(project, topic, fields) {
  return {
    memoryId: `${project}/${topic}`,
    revision: 1,
    project,
    topic,
    kind: fields.kind || 'rule',
    condition: fields.condition,
    finding: fields.finding,
    exception: fields.exception,
    evidence: fields.evidence,
    aliases: fields.aliases || [],
    expiresOn: '2099-12-31',
    withdrawn: false,
  }
}

const DATASET = [
  makeEntry('core-service', 'cache-lease', {
    aliases: ['cacheGuard', '缓存租约'],
    condition: '读取热点配置走只读缓存时',
    finding: '只读路径只校验缓存版本与单批上限，不刷新底层租约',
    exception: '正式写入时才刷新租约；超时回滚自动重建',
    evidence: 'src/CacheService.java:58',
  }),
  makeEntry('core-service', 'api-rate-limit', {
    aliases: ['RATE_TOO_FAST', '接口限流'],
    condition: '按租户调用热点查询接口时',
    finding: '单租户默认限流每秒 20 次，触发后返回 HTTP 429 与错误码 RATE_TOO_FAST',
    exception: '白名单租户可在后台配置独立速率上限',
    evidence: 'src/ApiRateLimiter.java:31',
  }),
  makeEntry('core-service', 'worker-mdc-restore', {
    aliases: ['CALLER_RUNS', 'MDC透传'],
    condition: '使用 WorkerPool 执行异步任务且触发 CALLER_RUNS 时',
    finding: 'finally 必须恢复原线程 prev MDC，而不能直接 clear',
    exception: '普通工作线程原本 MDC 为空时恢复等同于清空',
    evidence: 'src/WorkerPool.java:437',
  }),
  makeEntry('core-service', 'worker-abort-policy', {
    aliases: ['ABORT', '拒绝策略'],
    condition: '在线 Web 请求线程向共享线程池提交任务且池满时',
    finding: '默认采用 ABORT 拒绝策略而非 CALLER_RUNS，避免拖垮主线程',
    exception: '离线定时任务可显式指定 CALLER_RUNS',
    evidence: 'src/WorkerPool.java:68',
  }),
  makeEntry('core-service', 'http-retry-get-only', {
    aliases: ['gateway.retry.max', '网关重试'],
    condition: '外部网关 HttpClient 调用发生网络超时或 502 异常时',
    finding: '仅对幂等 GET 请求自动重试最多 2 次，间隔 200ms 退避',
    exception: 'POST 写接口禁止自动重试，须由业务方显式补偿',
    evidence: 'src/GatewayHttpClient.java:153',
  }),
  makeEntry('core-service', 'db-cursor-pagination', {
    aliases: ['深分页', '游标分页'],
    condition: '导出超过 10 万行历史报表做深分页查询时',
    finding: '禁止使用 LIMIT OFFSET，必须改用按主键 id 递增的游标分页',
    exception: '后台运营页面前 50 页允许保留传统页码分页',
    evidence: 'src/ReportExportMapper.xml:76',
  }),
  makeEntry('core-service', 'session-token-ttl', {
    aliases: ['REFRESH_TTL', '令牌过期'],
    condition: '签发或校验用户会话访问令牌与刷新令牌时',
    finding: 'Access Token 有效期 15 分钟，Refresh Token 有效期 7 天',
    exception: '用户修改密码或主动登出时立即吊销全部令牌',
    evidence: 'src/SessionManager.ts:94',
  }),
  makeEntry('core-service', 'webhook-hmac-verify', {
    aliases: ['X-Signature-256', '验签窗口'],
    condition: '接收外部回调 Webhook 请求做身份校验时',
    finding: '必须使用恒定时间比对 HMAC-SHA256 签名，并校验时间戳偏差不超过 5 分钟',
    exception: '本地开发 mock 模式可通过显式开关跳过验签',
    evidence: 'src/WebhookVerifier.go:42',
  }),
  makeEntry('payment-gateway', 'payment-idempotency', {
    aliases: ['IDEM_KEY', '支付幂等'],
    condition: '发起扣款或退款写接口请求时',
    finding: '必须携带客户端生成的 IDEM_KEY，服务端 Redis 幂等锁保留 24 小时',
    exception: '相同 IDEM_KEY 重试直接返回首次成功回执，不重复记账',
    evidence: 'src/PaymentController.java:112',
  }),
  makeEntry('payment-gateway', 'settlement-currency-minor', {
    aliases: ['MinorUnit', '金额分存储'],
    condition: '在账务与清结算模块存储或计算交易金额时',
    finding: '一律以整数最小货币单位（分）落库和运算，禁止使用浮点类型',
    exception: '前端展示层按币种精度格式化为小数字符串',
    evidence: 'src/SettlementCalc.java:49',
  }),
]

// expected: string[] = acceptable top-1 topics (for multi-branch, use expectAll: string[])
const CASES = [
  // 1. Bilingual Natural Language Recall (24 cases)
  { category: 'natural', project: 'core-service', query: '什么是缓存', expectTop1: ['cache-lease'] },
  { category: 'natural', project: 'core-service', query: '缓存呢', expectTop1: ['cache-lease'] },
  { category: 'natural', project: 'core-service', query: '介绍一下缓存租约', expectTop1: ['cache-lease'] },
  { category: 'natural', project: 'core-service', query: 'how does cacheGuard work', expectTop1: ['cache-lease'] },
  { category: 'natural', project: 'core-service', query: '什么是MDC', expectTop1: ['worker-mdc-restore'] },
  { category: 'natural', project: 'core-service', query: 'how does MDC work', expectTop1: ['worker-mdc-restore'] },
  { category: 'natural', project: 'core-service', query: '为什么不能清空MDC', expectTop1: ['worker-mdc-restore'] },
  { category: 'natural', project: 'core-service', query: '为什么用ABORT', expectTop1: ['worker-abort-policy'] },
  { category: 'natural', project: 'core-service', query: 'why use ABORT', expectTop1: ['worker-abort-policy'] },
  { category: 'natural', project: 'core-service', query: 'WorkerPool 拒绝策略', expectTop1: ['worker-abort-policy'] },
  { category: 'natural', project: 'core-service', query: 'WorkerPool怎么用', expectAll: ['worker-mdc-restore', 'worker-abort-policy'] },
  { category: 'natural', project: 'core-service', query: '接口限流怎么配的', expectTop1: ['api-rate-limit'] },
  { category: 'natural', project: 'core-service', query: 'RATE_TOO_FAST', expectTop1: ['api-rate-limit'] },
  { category: 'natural', project: 'core-service', query: '网关重试机制', expectTop1: ['http-retry-get-only'] },
  { category: 'natural', project: 'core-service', query: 'gateway.retry.max', expectTop1: ['http-retry-get-only'] },
  { category: 'natural', project: 'core-service', query: '深分页怎么优化', expectTop1: ['db-cursor-pagination'] },
  { category: 'natural', project: 'core-service', query: 'why avoid LIMIT OFFSET', expectTop1: ['db-cursor-pagination'] },
  { category: 'natural', project: 'core-service', query: '令牌过期策略', expectTop1: ['session-token-ttl'] },
  { category: 'natural', project: 'core-service', query: 'REFRESH_TTL', expectTop1: ['session-token-ttl'] },
  { category: 'natural', project: 'core-service', query: 'Webhook 怎么验签', expectTop1: ['webhook-hmac-verify'] },
  { category: 'natural', project: 'core-service', query: 'X-Signature-256', expectTop1: ['webhook-hmac-verify'] },
  { category: 'natural', project: 'payment-gateway', query: '支付幂等怎么保证', expectTop1: ['payment-idempotency'] },
  { category: 'natural', project: 'payment-gateway', query: 'IDEM_KEY', expectTop1: ['payment-idempotency'] },
  { category: 'natural', project: 'payment-gateway', query: '金额为什么不能用浮点', expectTop1: ['settlement-currency-minor'] },

  // 2. Facet, Unit, Exception & Multi-Branch Precision (16 cases)
  { category: 'facets', project: 'core-service', query: '超时回滚会自动重建吗', expectTop1: ['cache-lease'] },
  { category: 'facets', project: 'core-service', query: '离线定时任务能用 CALLER_RUNS 吗', expectTop1: ['worker-abort-policy'] },
  { category: 'facets', project: 'core-service', query: '接口限流触发后返回什么错误码', expectTop1: ['api-rate-limit'] },
  { category: 'facets', project: 'core-service', query: '单租户限流每秒多少次', expectTop1: ['api-rate-limit'] },
  { category: 'facets', project: 'core-service', query: '白名单租户能调整限流速率吗', expectTop1: ['api-rate-limit'] },
  { category: 'facets', project: 'core-service', query: '网关重试退避间隔是多少毫秒', expectTop1: ['http-retry-get-only'] },
  { category: 'facets', project: 'core-service', query: 'POST 写接口能自动重试吗', expectTop1: ['http-retry-get-only'] },
  { category: 'facets', project: 'core-service', query: '网关重试最多几次', expectTop1: ['http-retry-get-only'] },
  { category: 'facets', project: 'core-service', query: '后台运营页面前 50 页能用传统分页吗', expectTop1: ['db-cursor-pagination'] },
  { category: 'facets', project: 'core-service', query: 'Access Token 有效期多久', expectTop1: ['session-token-ttl'] },
  { category: 'facets', project: 'core-service', query: '修改密码后令牌会失效吗', expectTop1: ['session-token-ttl'] },
  { category: 'facets', project: 'core-service', query: 'Webhook 验签时间偏差上限几分钟', expectTop1: ['webhook-hmac-verify'] },
  { category: 'facets', project: 'core-service', query: '线程池拒绝策略和 MDC 透传分别怎么处理的', expectAll: ['worker-abort-policy', 'worker-mdc-restore'] },
  { category: 'facets', project: 'core-service', query: 'src/WorkerPool.java:68', expectTop1: ['worker-abort-policy'] },
  { category: 'facets', project: 'payment-gateway', query: 'Redis 幂等锁保留多少小时', expectTop1: ['payment-idempotency'] },
  { category: 'facets', project: 'payment-gateway', query: '重复 IDEM_KEY 会重复扣款吗', expectTop1: ['payment-idempotency'] },

  // 3. Anti-Hallucination: Unrelated & Filler Queries (must return 0) (15 cases)
  { category: 'unrelated', project: 'core-service', query: '今天天气怎么样', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: '帮我写一个冒泡排序', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'Kubernetes Ingress 怎么配置 TLS', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'React useEffect 依赖数组怎么写', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'GraphQL pagination best practices', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'what is this', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'how does it work', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: '什么', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: '请问一下', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: '怎么回事', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: '介绍一下', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'Kafka 消费者组重平衡原因', expectZero: true },
  { category: 'unrelated', project: 'core-service', query: 'Docker 多阶段构建怎么减小体积', expectZero: true },
  { category: 'unrelated', project: 'payment-gateway', query: 'PostgreSQL Vacuum 原理', expectZero: true },
  { category: 'unrelated', project: 'payment-gateway', query: '今天吃什么', expectZero: true },

  // 4. Anti-Hallucination: Missing-Attribute & Facet-Hijack Resistance (must return 0) (18 cases)
  { category: 'hijack', project: 'core-service', query: '缓存租约的错误码是什么', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'how does cache error code work', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '缓存 不相关', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'ABORT 错误码是什么', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'WorkerPool 超时时间是多少', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'WorkerPool 有效期多久', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'MDC 触发后返回什么错误码', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '深分页 过期时间是多少', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '深分页的错误码是什么', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '游标分页重试几次', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '网关重试返回什么错误码', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'Webhook 验签失败返回什么错误码', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '令牌过期的错误码是什么', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '接口限流的令牌有效期几天', expectZero: true },
  { category: 'hijack', project: 'core-service', query: '缓存租约收费标准多少钱', expectZero: true },
  { category: 'hijack', project: 'core-service', query: 'Webhook 限流每秒几次', expectZero: true },
  { category: 'hijack', project: 'payment-gateway', query: '支付幂等的错误码是什么', expectZero: true },
  { category: 'hijack', project: 'payment-gateway', query: '清结算金额存储的超时时间是多少毫秒', expectZero: true },

  // 5. Strict Cross-Project Isolation (must return 0) (10 cases)
  { category: 'isolation', project: 'core-service', query: 'IDEM_KEY', expectZero: true },
  { category: 'isolation', project: 'core-service', query: '支付幂等锁保留多久', expectZero: true },
  { category: 'isolation', project: 'core-service', query: 'MinorUnit', expectZero: true },
  { category: 'isolation', project: 'core-service', query: '清结算金额为什么用分存储', expectZero: true },
  { category: 'isolation', project: 'core-service', query: 'src/PaymentController.java:112', expectZero: true },
  { category: 'isolation', project: 'payment-gateway', query: 'WorkerPool', expectZero: true },
  { category: 'isolation', project: 'payment-gateway', query: 'RATE_TOO_FAST', expectZero: true },
  { category: 'isolation', project: 'payment-gateway', query: 'cacheGuard', expectZero: true },
  { category: 'isolation', project: 'payment-gateway', query: 'gateway.retry.max', expectZero: true },
  { category: 'isolation', project: 'payment-gateway', query: 'X-Signature-256', expectZero: true },
]

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return Number(sorted[idx].toFixed(2))
}

async function runBenchmark() {
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-bench-')))
  const options = { indexDir: path.join(tmpDir, 'index'), mode: 'lexical' }
  const categoryStats = {
    natural: { label: 'Bilingual Natural Recall (ZH & EN)', passed: 0, total: 0 },
    facets: { label: 'Facet, Unit & Exception Precision', passed: 0, total: 0 },
    unrelated: { label: 'Anti-Hallucination: Unrelated Rejection', passed: 0, total: 0 },
    hijack: { label: 'Anti-Hallucination: Facet-Hijack Defense', passed: 0, total: 0 },
    isolation: { label: 'Strict Cross-Project Isolation', passed: 0, total: 0 },
  }
  const failures = []
  const latencies = []
  let posTotal = 0
  let recallAt1 = 0
  let recallAt3 = 0
  let negTotal = 0
  let falsePositives = 0

  try {
    // Warm up SQLite FTS5 indexes once per project
    await recall(DATASET, 'core-service', 'cacheGuard', options)
    await recall(DATASET, 'payment-gateway', 'IDEM_KEY', options)

    for (const tc of CASES) {
      const stat = categoryStats[tc.category]
      stat.total++
      const t0 = performance.now()
      const res = await recall(DATASET, tc.project, tc.query, options)
      const elapsed = performance.now() - t0
      latencies.push(elapsed)
      const topics = res.entries.map(e => e.topic)

      let ok = false
      if (tc.expectZero) {
        negTotal++
        ok = res.total === 0 && topics.length === 0
        if (!ok) falsePositives++
      } else if (tc.expectAll) {
        posTotal++
        ok = tc.expectAll.every(t => topics.includes(t))
        if (ok) {
          recallAt1++
          recallAt3++
        }
      } else {
        posTotal++
        const hit1 = topics.length > 0 && tc.expectTop1.includes(topics[0])
        const hit3 = topics.slice(0, 3).some(t => tc.expectTop1.includes(t))
        if (hit1) recallAt1++
        if (hit3) recallAt3++
        ok = hit1
      }

      if (ok) {
        stat.passed++
      } else {
        failures.push({
          category: tc.category,
          project: tc.project,
          query: tc.query,
          expected: tc.expectZero ? '0 hits' : (tc.expectAll || tc.expectTop1),
          actual: topics,
        })
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  latencies.sort((a, b) => a - b)
  const totalCases = CASES.length
  const totalPassed = totalCases - failures.length

  return {
    ok: failures.length === 0,
    engine: 'Node.js 24 SQLite FTS5 (zero runtime dependencies)',
    node: process.versions.node,
    platform: process.platform,
    datasetSize: DATASET.length,
    totalCases,
    totalPassed,
    passRate: Number(((totalPassed / totalCases) * 100).toFixed(1)),
    recallAt1: Number(((recallAt1 / posTotal) * 100).toFixed(1)),
    recallAt3: Number(((recallAt3 / posTotal) * 100).toFixed(1)),
    falsePositiveRate: Number(((falsePositives / negTotal) * 100).toFixed(1)),
    positiveCases: posTotal,
    negativeCases: negTotal,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      max: percentile(latencies, 100),
    },
    categories: categoryStats,
    failures,
  }
}

function formatMarkdown(r) {
  const rows = Object.values(r.categories)
    .map(c => `| ${c.label} | ${c.passed} / ${c.total} | ${((c.passed / c.total) * 100).toFixed(1)}% |`)
    .join('\n')
  return [
    `### Recall & Anti-Hallucination Benchmark (${r.totalCases} cases)`,
    '',
    `| Category | Passed | Accuracy |`,
    `| --- | ---: | ---: |`,
    rows,
    `| **Overall** | **${r.totalPassed} / ${r.totalCases}** | **${r.passRate}%** |`,
    '',
    `- **Recall@1**: \`${r.recallAt1}%\` · **Recall@3**: \`${r.recallAt3}%\` (${r.positiveCases} positive queries)`,
    `- **Hallucination / False Positive Rate**: \`${r.falsePositiveRate}%\` (${r.negativeCases} negative / adversarial / cross-project queries)`,
    `- **Local FTS5 Latency**: p50 \`${r.latencyMs.p50} ms\` · p95 \`${r.latencyMs.p95} ms\` (Node.js ${r.node}, ${r.platform})`,
  ].join('\n')
}

if (require.main === module) {
  const flag = process.argv[2]
  runBenchmark().then(report => {
    if (flag === '--json') {
      console.log(JSON.stringify(report, null, 2))
    } else if (flag === '--markdown') {
      console.log(formatMarkdown(report))
    } else {
      console.log(formatMarkdown(report))
      if (report.failures.length) {
        console.error('\nFailures:')
        for (const f of report.failures) {
          console.error(`  [${f.category}] ${f.project} :: "${f.query}" -> expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)}`)
        }
      }
    }
    if (!report.ok) process.exitCode = 1
  }).catch(err => {
    console.error(err)
    process.exitCode = 1
  })
}

module.exports = { runBenchmark, DATASET, CASES }
