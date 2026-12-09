// 归档清单导入与继续受理（分析报告 ← 样品流转 → 数据审核）。
//
// 业务规则：
// - 归档员按来样关系接收整组档案（如北溪实验站的 LB-ARCH-31 / LB-ARCH-32）；
// - 逐件核对样品流转中的实际签收：存在同样品编号且「已确认」的流转记录才算已签收；
// - 已签收件：生成有效分析报告（已确认）并落一条数据审核待办；
// - 未签收件：保留办理号码，等实际签收后在原归档号下继续受理；
// - 幂等：同一份清单重复/并发提交，已受理件只生效一次，不重复生成审核。

import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  appendArchiveReceipt,
  getArchiveBatch,
  listArchiveReceipts,
  saveArchiveBatch,
  type ArchiveBatch,
  type ArchiveItemState,
  type ArchiveReceipt,
} from '@/data/archive-store'

export type ArchiveItemInput = {
  档案编号: string
  样本编号: string
  检测指标: string
  分析方法: string
}

export type IntakeResult = {
  ok: boolean
  message: string
  batch: ArchiveBatch | null
  receipt: ArchiveReceipt | null
}

function now(): string {
  return new Date().toISOString()
}

/** 核对单件来样的实际签收：样品流转中存在同样品编号且已确认的记录。 */
export function checkSampleSigned(样本编号: string): { signed: boolean; transfer: EntryRow | null } {
  const code = 样本编号.trim()
  if (!code) return { signed: false, transfer: null }
  const hit = listRows('transfer').find(
    (row) => String(row['样品编号']).trim() === code && row.status === '已确认',
  )
  return { signed: Boolean(hit), transfer: hit ?? null }
}

/** 为单件档案落实受理。已受理的直接跳过（只生效一次）；未签收的保持待签收。 */
function settleItem(batch: ArchiveBatch, item: ArchiveItemState): void {
  const { signed } = checkSampleSigned(item.样本编号)
  item.签收状态 = signed ? '已签收' : '未签收'
  if (!signed) {
    if (item.办理结果 !== '已受理') item.办理结果 = '待签收'
    return
  }
  if (item.办理结果 === '已受理') return

  // 有效报告：按档案编号复用已有报告，没有才登记，避免重复受理产生重复报告
  const labRows = listRows('lab')
  let report = labRows.find((row) => String(row['登记编号']) === item.档案编号)
  if (!report) {
    const id = Math.max(0, ...labRows.map((row) => Number(row.id) || 0)) + 1
    report = {
      id,
      status: '已确认',
      pending: false,
      abnormal: false,
      样本编号: item.样本编号,
      检测指标: item.检测指标,
      分析方法: item.分析方法,
      登记编号: item.档案编号,
      负责人: '归档受理',
      生效版本: `v1.${id}`,
      附注: `归档号 ${batch.归档号} 接收，来源 ${batch.来源单位}`,
    }
    saveRows('lab', [...labRows, report])
  }

  // 数据审核待办：附注带档案编号，已存在则复用，保证同一份档案只生成一次审核
  const auditRows = listRows('audit')
  let audit = auditRows.find((row) => String(row['附注']).includes(`档案 ${item.档案编号}`))
  if (!audit) {
    const id = Math.max(0, ...auditRows.map((row) => Number(row.id) || 0)) + 1
    const 审核编号 = `AUDIT-${batch.归档号}-${item.档案编号}`
    audit = {
      id,
      status: '草稿',
      pending: true,
      abnormal: false,
      审核编号,
      审核结论: '待审核',
      审核日期: now().slice(0, 10),
      登记编号: 审核编号,
      负责人: '审核组',
      生效版本: `v1.${id}`,
      附注: `归档 ${batch.归档号}｜档案 ${item.档案编号}｜样本 ${item.样本编号}`,
    }
    saveRows('audit', [...auditRows, audit])
  }

  item.办理结果 = '已受理'
  item.审核编号 = String(audit['审核编号'])
  item.报告ID = Number(report.id)
}

function refreshBatchStatus(batch: ArchiveBatch): void {
  const accepted = batch.items.filter((item) => item.办理结果 === '已受理').length
  batch.状态 =
    accepted === 0 ? '待签收' : accepted === batch.items.length ? '全部受理' : '部分受理'
  batch.更新时间 = now()
}

function buildReceipt(batch: ArchiveBatch, 阶段: string): ArchiveReceipt {
  return {
    回执编号: `RCPT-${batch.归档号}-${batch.受理次数}`,
    归档号: batch.归档号,
    阶段,
    时间: batch.更新时间,
    来源单位: batch.来源单位,
    已受理数: batch.items.filter((item) => item.办理结果 === '已受理').length,
    待签收数: batch.items.filter((item) => item.办理结果 !== '已受理').length,
    条目: batch.items.map((item) => ({
      档案编号: item.档案编号,
      办理结果: item.办理结果,
      办理号码: item.办理号码,
      审核编号: item.审核编号,
      说明:
        item.办理结果 === '已受理'
          ? `样品已签收，报告已生成并送数据审核（${item.审核编号}）`
          : '缺少收样确认，待实际签收后凭办理号码在原归档号继续受理',
    })),
  }
}

function validateItems(items: ArchiveItemInput[]): string | null {
  const seen = new Set<string>()
  for (const item of items) {
    if (!item.档案编号.trim()) return '清单中存在缺少档案编号的条目'
    if (!item.样本编号.trim()) return `档案 ${item.档案编号} 缺少样本编号`
    if (seen.has(item.档案编号.trim())) return `档案编号 ${item.档案编号} 在清单中重复`
    seen.add(item.档案编号.trim())
  }
  return null
}

/**
 * 归档清单导入。归档号已存在时按继续受理核对（合并新条目、复用已受理结果），
 * 同一份清单重复或并发提交不会重复生成审核。
 */
export function receiveArchiveList(input: {
  归档号: string
  来源单位: string
  清单文件: string
  items: ArchiveItemInput[]
}): IntakeResult {
  const 归档号 = input.归档号.trim()
  if (!归档号) {
    return { ok: false, message: '缺少归档号，无法登记归档清单', batch: null, receipt: null }
  }
  if (input.items.length === 0) {
    return { ok: false, message: '归档清单为空，请至少登记一件档案', batch: null, receipt: null }
  }
  const invalid = validateItems(input.items)
  if (invalid) {
    return { ok: false, message: invalid, batch: null, receipt: null }
  }

  const existing = getArchiveBatch(归档号)
  const 阶段 = existing ? '继续受理' : '导入'
  const batch: ArchiveBatch =
    existing ??
    ({
      归档号,
      来源单位: input.来源单位.trim() || '北溪实验站',
      清单文件: input.清单文件.trim(),
      状态: '待签收',
      受理次数: 0,
      创建时间: now(),
      更新时间: now(),
      items: [],
    } satisfies ArchiveBatch)

  // 合并清单条目：新条目分配办理号码；已有条目保持原办理状态（幂等）
  for (const raw of input.items) {
    const found = batch.items.find((item) => item.档案编号 === raw.档案编号.trim())
    if (found) continue
    batch.items.push({
      档案编号: raw.档案编号.trim(),
      样本编号: raw.样本编号.trim(),
      检测指标: raw.检测指标.trim(),
      分析方法: raw.分析方法.trim(),
      办理号码: `BL-${归档号}-${String(batch.items.length + 1).padStart(2, '0')}`,
      签收状态: '未签收',
      办理结果: '待签收',
      审核编号: '',
      报告ID: null,
    })
  }

  batch.受理次数 += 1
  for (const item of batch.items) {
    settleItem(batch, item)
  }
  refreshBatchStatus(batch)
  saveArchiveBatch(batch)

  const receipt = buildReceipt(batch, 阶段)
  appendArchiveReceipt(receipt)

  const message =
    阶段 === '导入'
      ? `归档清单 ${归档号} 已登记：已受理 ${receipt.已受理数} 件，待签收 ${receipt.待签收数} 件`
      : `归档号 ${归档号} 已存在，按继续受理核对：已受理 ${receipt.已受理数} 件，待签收 ${receipt.待签收数} 件（已受理件不重复生成审核）`
  return { ok: true, message, batch, receipt }
}

/** 继续受理：另一件实际签收后，在原归档号下补办未签收件。 */
export function continueArchiveIntake(归档号输入: string): IntakeResult {
  const 归档号 = 归档号输入.trim()
  const batch = getArchiveBatch(归档号)
  if (!batch) {
    return { ok: false, message: `没有找到归档号 ${归档号} 的归档清单`, batch: null, receipt: null }
  }

  batch.受理次数 += 1
  for (const item of batch.items) {
    settleItem(batch, item)
  }
  refreshBatchStatus(batch)
  saveArchiveBatch(batch)

  const receipt = buildReceipt(batch, '继续受理')
  appendArchiveReceipt(receipt)
  return {
    ok: true,
    message: `归档号 ${归档号} 继续受理完成：已受理 ${receipt.已受理数} 件，待签收 ${receipt.待签收数} 件`,
    batch,
    receipt,
  }
}

/**
 * 按实际归档号核查：分清哪件已可办理（已受理、审核待办可查），
 * 哪件仍待签收（未生成审核，不能用作审核结论），并列出各阶段回执。
 */
export function archiveAuditView(归档号输入: string) {
  const batch = getArchiveBatch(归档号输入.trim())
  if (!batch) return null
  const audits = listRows('audit')
  return {
    batch,
    items: batch.items.map((item) => {
      const audit = item.审核编号
        ? audits.find((row) => String(row['审核编号']) === item.审核编号)
        : undefined
      return {
        ...item,
        可办理: item.办理结果 === '已受理',
        审核状态: audit ? String(audit.status) : item.审核编号 ? '缺失' : '—',
      }
    }),
    receipts: listArchiveReceipts(batch.归档号),
  }
}
