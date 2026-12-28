'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const timers = require('node:timers/promises')
const { Invalid, check, SHA, candidate, identity } = require('../../scripts/storage.cjs')
const cli = require('../../scripts/notify.cjs')

const LIMIT = 200
const READ_DELAYS_MS = [0, 1000, 2000, 4000]
// 回执可扩展，但未知字段名也可能含业务数据，不直接输出。
const RECEIPT_FIELDS = ['record_id_list', 'ignored_fields', 'record_not_found', 'errors', 'warnings',
  'failed_records', 'rev', 'base_token', 'table_id', 'code', 'success', 'partial', 'failed_count', 'missed_count']
const MAX_OUTPUT = 8 * 1024 * 1024
const { FIXED, fixedFields, fixedDigest } = require('./review-row.cjs')
const COLUMNS = [...FIXED, '我的决策', '我的补充', '生效状态']
const STATUS = new Set(['pending', 'deferred', 'stale', 'accepted', 'rejected', 'revised', 'withdrawn'])
const RECORD = /^rec\w+$/

function project(ctx, proposals) {
  check(Array.isArray(proposals))
  const rows = new Map()
  for (const proposal of proposals) {
    const { proposalId, baseRevision, proposalDigest, entry, status } = proposal
    check(typeof proposalId === 'string' && SHA.test(proposalId) && !rows.has(proposalId))
    if (status === 'isolated') {
      check(typeof proposal.fixedDigest === 'string' && SHA.test(proposal.fixedDigest))
      rows.set(proposalId, proposal)
      continue
    }
    check(typeof proposalDigest === 'string' && SHA.test(proposalDigest))
    check(Number.isSafeInteger(baseRevision) && baseRevision >= 0 && STATUS.has(status))
    const item = candidate(entry, ctx.projects)
    check(identity(item) === proposal.memoryId)
    rows.set(proposalId, { ...fixedFields({ ...proposal, entry: item }), 生效状态: status })
  }
  return rows
}

function clean(result) {
  check(result && typeof result === 'object' && !Array.isArray(result), 'INVALID_RESPONSE')
  check(!result.error && !result.warning && !result._content_safety_alert, 'API_ERROR_OR_WARNING')
  check(!result.partial && result.success !== false && result.ok !== false, 'PARTIAL_OR_FAILED')
  if (Object.hasOwn(result, 'code')) check(result.code === 0, 'API_ERROR_CODE')
  for (const key of ['failed_count', 'missed_count']) {
    if (Object.hasOwn(result, key)) check(result[key] === 0, key.toUpperCase())
  }
  for (const key of ['ignored_fields', 'record_not_found', 'errors', 'warnings', 'failed_records']) {
    if (Object.hasOwn(result, key)) check(Array.isArray(result[key]) && result[key].length === 0, key.toUpperCase())
  }
}

async function connect(config, trace) {
  cli.validateFeishu(config)
  const { appId, reviewBaseToken, reviewTableId } = config
  const bot = await cli.botArgs(appId)
  async function call(command, args = [], { cwd, write } = {}) {
    const target = ['--base-token', reviewBaseToken]
    if (command !== '+table-list') target.push('--table-id', reviewTableId)
    const reply = await cli.lark(['base', command, ...target, ...bot, '--format', 'json', ...args], undefined,
      { cwd, maxOutput: MAX_OUTPUT })
    if (write) {
      trace.stage = write + '_RECEIPT'
      const keys = Object.keys(reply?.data ?? {})
      trace.receiptFields = keys.filter(key => RECEIPT_FIELDS.includes(key))
      trace.otherFieldCount = keys.length - trace.receiptFields.length
    }
    clean(reply)
    check(reply.ok === true && reply.identity === 'bot', 'INVALID_BOT_RESPONSE')
    check((Object.hasOwn(reply, 'dry_run') ? reply.dry_run : false) === args.includes('--dry-run'), 'DRY_RUN_MISMATCH')
    if (reply.meta !== undefined) {
      clean(reply.meta)
      if (reply.meta.pagination !== undefined) check(reply.meta.pagination.complete === true)
    }
    clean(reply.data)
    if (Object.hasOwn(reply.data, 'base_token')) check(reply.data.base_token === reviewBaseToken, 'BASE_MISMATCH')
    if (Object.hasOwn(reply.data, 'table_id')) check(reply.data.table_id === reviewTableId, 'TABLE_MISMATCH')
    if (command !== '+record-list' && Object.hasOwn(reply.data, 'has_more')) check(reply.data.has_more === false)
    return reply.data
  }
  const tables = cli.baseList(await call('+table-list'), 'tables')
  const ids = tables.map(table => {
    if (Object.hasOwn(table, 'id') && Object.hasOwn(table, 'table_id')) check(table.id === table.table_id)
    return Object.hasOwn(table, 'id') ? table.id : table.table_id
  })
  check(ids.every(id => typeof id === 'string' && /^tbl\w+$/.test(id)))
  check(ids.filter(id => id === reviewTableId).length === 1)
  const fields = cli.baseList(await call('+field-list'), 'fields')
  check(cli.reviewFields(fields), 'FIELD_SCHEMA_MISMATCH')
  return { call, appId, trace, fields: new Map(fields.map(field => [field.name, field])),
    url: `/open-apis/base/v3/bases/${reviewBaseToken}/tables/${reviewTableId}/records` }
}

// 以列名解码，不依赖返回顺序。整表读完前不允许写入；陌生行也可能是关联键被篡改的提案。
async function scan(base, local) {
  const projection = COLUMNS.flatMap(name => ['--field-id', name])
  const rows = new Map()
  const ids = new Set()
  let revision
  for (;;) {
    const offset = rows.size
    const page = await base.call('+record-list', [...projection, '--offset', String(offset), '--limit', String(LIMIT)])
    const { fields, data, record_id_list: records, has_more: more } = page
    check(Array.isArray(fields) && fields.length === COLUMNS.length && COLUMNS.every(name => fields.includes(name)))
    if (page.field_type_list !== undefined) check(isDeepStrictEqual(page.field_type_list, fields.map(k => base.fields.get(k).type)))
    if (page.field_id_list !== undefined) {
      const keys = page.field_id_list
      check(Array.isArray(keys) && keys.length === fields.length && new Set(keys).size === fields.length)
      fields.forEach((name, i) => {
        const field = base.fields.get(name)
        check(typeof keys[i] === 'string' && keys[i] && (field.id ?? field.field_id ?? keys[i]) === keys[i])
      })
    }
    check(Array.isArray(data) && data.length <= LIMIT && Array.isArray(records) && records.length === data.length)
    check(typeof more === 'boolean' && (data.length > 0 || (!more && offset === 0)))
    if (page.rev !== undefined) check(Number.isSafeInteger(page.rev) && page.rev >= 0)
    if (offset === 0) revision = page.rev
    check(page.rev === revision, 'PAGE_REVISION_CHANGED')
    if (page.query_context?.record_scope !== undefined) check(page.query_context.record_scope === 'all_records')
    if (page.records_count !== undefined) check(page.records_count === data.length)
    if (page.next_offset !== undefined && more) check(page.next_offset === offset + data.length)
    for (const [index, cells] of data.entries()) {
      const id = records[index]
      check(typeof id === 'string' && RECORD.test(id) && !ids.has(id))
      check(Array.isArray(cells) && cells.length === fields.length)
      const row = Object.fromEntries(fields.map((key, i) => [key, cells[i]]))
      const expected = local.get(row.proposalId)
      check(expected && !rows.has(row.proposalId), 'UNKNOWN_OR_DUPLICATE_PROPOSAL')
      const matches = expected.status === 'isolated' ? fixedDigest(row) === expected.fixedDigest
        : FIXED.every(key => row[key] === expected[key])
      check(matches, 'FIXED_FIELD_MISMATCH')
      check(STATUS.has(row.生效状态), 'INVALID_STATUS')
      ids.add(id)
      rows.set(row.proposalId, { id, status: row.生效状态 })
    }
    if (!more) return { rows, ids }
  }
}

// 异常对账只提供现场计数，不能证明本次写入成功，也不能掩盖首个错误。
async function readbackMatched(base, local) {
  try {
    const { rows } = await scan(base, local)
    return [...rows].filter(([key, row]) => row.status === local.get(key).生效状态).length
  } catch {
    return null
  }
}

async function writeBatches(base, before, create, update) {
  const createdIds = new Map()
  for (let i = 0; i < create.length; i += LIMIT) {
    const items = create.slice(i, i + LIMIT)
    const ids = await batch(base, 'create', { create_records: items }, items.length)
    for (const id of ids) {
      check(typeof id === 'string' && RECORD.test(id) && !before.ids.has(id), 'INVALID_CREATED_ID')
      before.ids.add(id)
    }
    // 批量创建回执不假定 ID 顺序，回读时按提案验证所属批次。
    const batchIds = new Set(ids)
    for (const item of items) createdIds.set(item.proposalId, batchIds)
  }
  for (let i = 0; i < update.length; i += LIMIT) {
    const items = update.slice(i, i + LIMIT)
    const ids = await batch(base, 'update', { update_records: Object.fromEntries(items) }, items.length)
    if (ids !== undefined) check(items.every(([id]) => ids.includes(id)), 'UPDATE_ID_MISMATCH')
  }
  return createdIds
}

async function batch(base, action, body, count) {
  const { trace } = base
  const write = action.toUpperCase()
  trace.stage = write + '_PREVIEW'
  delete trace.receiptFields
  delete trace.otherFieldCount
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'))
  try {
    fs.writeFileSync(path.join(cwd, 'batch.json'), JSON.stringify(body), { flag: 'wx', mode: 0o600 })
    const command = `+record-batch-${action}`
    const args = ['--json', '@./batch.json']
    const preview = await base.call(command, [...args, '--dry-run'], { cwd })
    if (preview.context !== undefined) check(preview.context.app_id === base.appId && !preview.context.user_open_id)
    check(!Object.hasOwn(preview, 'files'))
    check(isDeepStrictEqual(preview.api, [{ method: 'POST', url: base.url + '/batch_' + action, body }]), 'PREVIEW_MISMATCH')
    trace.stage = write + '_REQUEST'
    trace[action + 'Attempted'] = true
    const receipt = await base.call(command, args, { cwd, write })
    const ids = receipt.record_id_list
    // 1.0.93 的更新回执可以为空，是否生效必须看回读结果。
    if (action === 'update' && ids === undefined) return
    if (!Array.isArray(ids) || ids.length !== count) {
      trace.expectedCount = count
      trace.actualCount = Array.isArray(ids) ? ids.length : null
      throw new Invalid('RECORD_ID_COUNT_MISMATCH')
    }
    return ids
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}

// 只有刚创建的行尚不可见、或本轮更新仍读到原值，才可能是异步延迟。
async function verify(base, local, before, createdIds) {
  const { trace } = base
  for (const delay of READ_DELAYS_MS) {
    if (delay) await timers.setTimeout(delay)
    trace.stage = 'READ_AFTER'
    const after = await scan(base, local)
    trace.stage = 'VERIFY'
    trace.missingCreates = 0
    trace.staleUpdates = 0
    let verified = 0
    for (const [key, expected] of local) {
      const old = before.rows.get(key)
      const row = after.rows.get(key)
      // 隔离项不补建、不回写，已有行必须在两次扫描中保持一致。
      if (expected.status === 'isolated') {
        check(isDeepStrictEqual(row, old), 'ISOLATED_ROW_CHANGED')
        continue
      }
      if (!row) {
        check(!old, 'EXISTING_ROW_MISSING')
        trace.missingCreates++
        continue
      }
      check(old ? old.id === row.id : createdIds.get(key).has(row.id), 'RECORD_ID_MISMATCH')
      if (row.status === expected.生效状态) {
        verified++
        continue
      }
      check(old?.status === row.status, 'UNEXPECTED_STATUS')
      trace.staleUpdates++
    }
    if (!trace.missingCreates && !trace.staleUpdates) return verified
  }
  throw new Invalid('READBACK_TIMEOUT')
}

/** 仅同步本地全量提案；表内决定与补充不参与状态计算，也不回写。 */
async function syncReview(ctx, proposals) {
  const trace = { ok: false, stage: 'CHECK_SCHEMA', createAttempted: false, updateAttempted: false }
  try {
    const local = project(ctx, proposals)
    const base = await connect(ctx.feishu, trace)
    trace.stage = 'READ_BEFORE'
    const before = await scan(base, local)
    const create = []
    const update = []
    let isolated = 0
    for (const row of local.values()) {
      if (row.status === 'isolated') {
        isolated++
        continue
      }
      const old = before.rows.get(row.proposalId)
      if (!old) create.push(row)
      else if (old.status !== row.生效状态) update.push([old.id, { 生效状态: row.生效状态 }])
    }
    let createdIds
    try {
      createdIds = await writeBatches(base, before, create, update)
    } catch (error) {
      if (trace.createAttempted || trace.updateAttempted) trace.readbackMatched = await readbackMatched(base, local)
      throw error
    }
    const verified = await verify(base, local, before, createdIds)
    const total = local.size - isolated
    return { ok: true, total, created: create.length, updated: update.length,
      unchanged: total - create.length - update.length, verified, ...(isolated ? { isolated } : {}) }
  } catch (error) {
    // 仅向 CLI 传递内部错误码和统计，不转发第三方异常、路径或原始回包。
    const reason = error instanceof Invalid && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_OR_CALL_FAILED'
    throw new Invalid(JSON.stringify({ ...trace, reason }))
  }
}

module.exports = { syncReview }
