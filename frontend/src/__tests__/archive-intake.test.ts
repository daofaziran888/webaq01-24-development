/**
 * 归档清单导入与继续受理测试
 * 北溪实验站原测量清单：LB-ARCH-31（样品已签收）/ LB-ARCH-32（样品未签收）
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows, allRows, listRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import {
  receiveArchiveList,
  continueArchiveIntake,
  archiveAuditView,
  checkSampleSigned,
} from '@/domain/archive'
import {
  listArchiveBatches,
  listArchiveReceipts,
  resetArchiveIntake,
} from '@/data/archive-store'
import { createEntry, runAction } from '@/api/local-service'

const BEIXI_ITEMS = [
  { 档案编号: 'LB-ARCH-31', 样本编号: 'SAMPLE-0031', 检测指标: '溶解氧', 分析方法: '碘量法' },
  { 档案编号: 'LB-ARCH-32', 样本编号: 'SAMPLE-0032', 检测指标: '氨氮', 分析方法: '纳氏试剂分光光度法' },
]

function resetAll() {
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, rows.map((r) => ({ ...r })))
  }
  resetArchiveIntake()
}

function importBeixi() {
  return receiveArchiveList({
    归档号: 'ARCH-0001',
    来源单位: '北溪实验站',
    清单文件: 'BX-2026-测量清单',
    items: BEIXI_ITEMS.map((item) => ({ ...item })),
  })
}

function signForSample(sampleCode: string) {
  const transfers = listRows('transfer').map((row) =>
    String(row['样品编号']) === sampleCode ? { ...row, status: '已确认', pending: false } : row,
  )
  saveRows('transfer', transfers)
}

beforeEach(() => resetAll())

// ============================================================
// 签收核对
// ============================================================
describe('归档受理：来样签收核对', () => {
  it('样品流转中已确认的来样判定为已签收', () => {
    expect(checkSampleSigned('SAMPLE-0031').signed).toBe(true)
  })

  it('样品流转中未确认的来样判定为未签收', () => {
    expect(checkSampleSigned('SAMPLE-0032').signed).toBe(false)
  })

  it('没有流转记录的样品编号判定为未签收', () => {
    expect(checkSampleSigned('SAMPLE-9999').signed).toBe(false)
  })
})

// ============================================================
// 清单导入：一件已签收、一件未签收
// ============================================================
describe('归档清单导入（两件收样进度不同）', () => {
  it('整组导入后批次状态为部分受理', () => {
    const result = importBeixi()
    expect(result.ok).toBe(true)
    expect(result.batch?.状态).toBe('部分受理')
    expect(result.batch?.items).toHaveLength(2)
  })

  it('已签收件生成有效报告并落入数据审核待办', () => {
    const labBefore = listRows('lab').length
    const auditBefore = listRows('audit').length
    const result = importBeixi()

    const item31 = result.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-31')
    expect(item31?.签收状态).toBe('已签收')
    expect(item31?.办理结果).toBe('已受理')
    expect(item31?.审核编号).toContain('ARCH-0001')

    // 有效报告：已确认、登记编号即档案编号
    expect(listRows('lab')).toHaveLength(labBefore + 1)
    const report = listRows('lab').find((r) => String(r['登记编号']) === 'LB-ARCH-31')
    expect(report).toBeDefined()
    expect(report?.status).toBe('已确认')
    expect(String(report?.['样本编号'])).toBe('SAMPLE-0031')

    // 数据审核待办：pending 且结论为待审核
    expect(listRows('audit')).toHaveLength(auditBefore + 1)
    const audit = listRows('audit').find((r) => String(r['审核编号']) === item31?.审核编号)
    expect(audit).toBeDefined()
    expect(audit?.pending).toBe(true)
    expect(String(audit?.['审核结论'])).toBe('待审核')
  })

  it('未签收件保留办理号码且不生成审核', () => {
    const auditBefore = listRows('audit').length
    const result = importBeixi()

    const item32 = result.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-32')
    expect(item32?.签收状态).toBe('未签收')
    expect(item32?.办理结果).toBe('待签收')
    expect(item32?.办理号码).toBe('BL-ARCH-0001-02')
    expect(item32?.审核编号).toBe('')

    // 只有已签收件落了审核待办
    expect(listRows('audit')).toHaveLength(auditBefore + 1)
    expect(
      listRows('audit').some((r) => String(r['附注']).includes('LB-ARCH-32')),
    ).toBe(false)
  })

  it('导入回执逐条给出办理结果与后续办理号码', () => {
    const result = importBeixi()
    const receipt = result.receipt
    expect(receipt).not.toBeNull()
    expect(receipt?.阶段).toBe('导入')
    expect(receipt?.已受理数).toBe(1)
    expect(receipt?.待签收数).toBe(1)
    const line31 = receipt?.条目.find((e) => e.档案编号 === 'LB-ARCH-31')
    const line32 = receipt?.条目.find((e) => e.档案编号 === 'LB-ARCH-32')
    expect(line31?.办理结果).toBe('已受理')
    expect(line31?.审核编号).toContain('ARCH-0001')
    expect(line32?.办理结果).toBe('待签收')
    expect(line32?.办理号码).toBe('BL-ARCH-0001-02')
  })
})

// ============================================================
// 幂等：重复/并发提交同一清单
// ============================================================
describe('归档清单重复提交（并发幂等）', () => {
  it('同一份清单连续提交两次，已受理件只生效一次', () => {
    const first = importBeixi()
    const auditAfterFirst = listRows('audit').length
    const labAfterFirst = listRows('lab').length

    const second = importBeixi()
    expect(second.ok).toBe(true)
    expect(listRows('audit')).toHaveLength(auditAfterFirst)
    expect(listRows('lab')).toHaveLength(labAfterFirst)

    // 审核编号保持不变
    const item31 = second.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-31')
    const first31 = first.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-31')
    expect(item31?.审核编号).toBe(first31?.审核编号)
  })

  it('重复提交按继续受理核对，回执仍可查回', () => {
    importBeixi()
    importBeixi()
    const receipts = listArchiveReceipts('ARCH-0001')
    expect(receipts).toHaveLength(2)
    expect(receipts[0].阶段).toBe('导入')
    expect(receipts[1].阶段).toBe('继续受理')
    // 只有一个批次
    expect(listArchiveBatches()).toHaveLength(1)
  })
})

// ============================================================
// 继续受理：另一件签收后在原归档号补办
// ============================================================
describe('继续受理（签收齐备后补办）', () => {
  it('第二件签收后继续受理，只补一件审核，已受理件不重复', () => {
    importBeixi()
    const auditAfterImport = listRows('audit').length

    // 样品流转中补签收 SAMPLE-0032
    signForSample('SAMPLE-0032')

    const result = continueArchiveIntake('ARCH-0001')
    expect(result.ok).toBe(true)
    expect(result.batch?.状态).toBe('全部受理')

    // 只新增一件审核（LB-ARCH-32），LB-ARCH-31 不重复生成
    expect(listRows('audit')).toHaveLength(auditAfterImport + 1)
    const item32 = result.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-32')
    expect(item32?.办理结果).toBe('已受理')
    expect(item32?.审核编号).toContain('ARCH-0001')
    expect(item32?.办理号码).toBe('BL-ARCH-0001-02')

    const item31 = result.batch?.items.find((i) => i.档案编号 === 'LB-ARCH-31')
    expect(item31?.审核编号).toBe('AUDIT-ARCH-0001-LB-ARCH-31')
  })

  it('继续受理后再次提交同一清单仍不重复生成审核', () => {
    importBeixi()
    signForSample('SAMPLE-0032')
    continueArchiveIntake('ARCH-0001')
    const auditCount = listRows('audit').length

    // 并发重复提交同一份清单
    importBeixi()
    importBeixi()
    expect(listRows('audit')).toHaveLength(auditCount)
  })

  it('不存在的归档号继续受理给出明确提示', () => {
    const result = continueArchiveIntake('ARCH-9999')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('ARCH-9999')
  })

  it('两个阶段的回执都能按归档号查回，且与审核记录一致', () => {
    importBeixi()
    signForSample('SAMPLE-0032')
    continueArchiveIntake('ARCH-0001')

    const receipts = listArchiveReceipts('ARCH-0001')
    expect(receipts).toHaveLength(2)
    expect(receipts.map((r) => r.阶段)).toEqual(['导入', '继续受理'])

    // 回执里的审核编号都能在数据审核台账查到
    const audits = listRows('audit')
    for (const receipt of receipts) {
      for (const line of receipt.条目) {
        if (line.审核编号) {
          expect(audits.some((a) => String(a['审核编号']) === line.审核编号)).toBe(true)
        }
      }
    }
  })
})

// ============================================================
// 按归档号核查
// ============================================================
describe('按实际归档号核查', () => {
  it('能分清哪件已可办、哪件待签收，未签收件没有审核结论可用', () => {
    importBeixi()
    const view = archiveAuditView('ARCH-0001')
    expect(view).not.toBeNull()

    const item31 = view?.items.find((i) => i.档案编号 === 'LB-ARCH-31')
    const item32 = view?.items.find((i) => i.档案编号 === 'LB-ARCH-32')
    expect(item31?.可办理).toBe(true)
    expect(item31?.审核状态).toBe('草稿')
    expect(item32?.可办理).toBe(false)
    expect(item32?.审核状态).toBe('—')
  })

  it('审核台账按归档号检索只命中已受理件', () => {
    importBeixi()
    const matched = listRows('audit').filter((r) => String(r['审核编号']).includes('ARCH-0001'))
    expect(matched).toHaveLength(1)
    expect(String(matched[0]['附注'])).toContain('LB-ARCH-31')
  })

  it('不存在的归档号核查返回空', () => {
    expect(archiveAuditView('ARCH-0000')).toBeNull()
  })
})

// ============================================================
// 既有链路回归
// ============================================================
describe('既有报告生成回归', () => {
  it('逐份登记并生成报告仍正常完成', () => {
    const created = createEntry('lab', {
      样本编号: 'LAB-REG-01',
      检测指标: 'COD',
      分析方法: '重铬酸钾法',
    })
    expect(created.ok).toBe(true)

    const row = listRows('lab').find((r) => String(r['样本编号']) === 'LAB-REG-01')
    expect(row).toBeDefined()
    const acted = runAction('lab', Number(row?.id), '生成报告')
    expect(acted.ok).toBe(true)
    expect(listRows('lab').find((r) => r.id === row?.id)?.status).toBe('已确认')
  })

  it('缺少必填字段的登记被拦截', () => {
    const result = createEntry('lab', { 样本编号: 'LAB-X' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('检测指标')
  })
})
