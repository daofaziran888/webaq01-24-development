// 归档清单批次与办理回执的本地持久化。
// 独立于业务记录存储（enviro-monitor-desk:entries），只被归档受理链路引用，
// 随「接收归档」面板按需加载，不进首屏脚本。

export type ArchiveItemState = {
  档案编号: string
  样本编号: string
  检测指标: string
  分析方法: string
  /** 后续办理号码：导入时分配，凭它在原归档号下继续受理 */
  办理号码: string
  /** 实际签收核对结果：已签收 / 未签收 */
  签收状态: string
  /** 办理结果：已受理 / 待签收 */
  办理结果: string
  /** 已受理时对应的数据审核待办编号 */
  审核编号: string
  /** 已受理时生成的分析报告记录 id */
  报告ID: number | null
}

export type ArchiveBatch = {
  归档号: string
  来源单位: string
  清单文件: string
  /** 待签收 / 部分受理 / 全部受理 */
  状态: string
  /** 受理轮次：首次导入记 1，每次继续受理递增 */
  受理次数: number
  创建时间: string
  更新时间: string
  items: ArchiveItemState[]
}

export type ArchiveReceiptItem = {
  档案编号: string
  办理结果: string
  办理号码: string
  审核编号: string
  说明: string
}

export type ArchiveReceipt = {
  回执编号: string
  归档号: string
  /** 导入 / 继续受理 */
  阶段: string
  时间: string
  来源单位: string
  已受理数: number
  待签收数: number
  条目: ArchiveReceiptItem[]
}

type ArchiveIntakeData = {
  batches: ArchiveBatch[]
  receipts: ArchiveReceipt[]
}

const STORAGE_KEY = 'enviro-monitor-desk:archive-intake'

function read(): ArchiveIntakeData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { batches: [], receipts: [] }
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return { batches: [], receipts: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<ArchiveIntakeData>
    return {
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
    }
  } catch {
    return { batches: [], receipts: [] }
  }
}

function write(data: ArchiveIntakeData): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  }
}

export function listArchiveBatches(): ArchiveBatch[] {
  return read().batches
}

export function getArchiveBatch(归档号: string): ArchiveBatch | null {
  return read().batches.find((batch) => batch.归档号 === 归档号) ?? null
}

/** 按归档号写回批次（存在则覆盖，否则追加）。 */
export function saveArchiveBatch(batch: ArchiveBatch): void {
  const data = read()
  const index = data.batches.findIndex((item) => item.归档号 === batch.归档号)
  if (index >= 0) {
    data.batches[index] = batch
  } else {
    data.batches.push(batch)
  }
  write(data)
}

export function listArchiveReceipts(归档号?: string): ArchiveReceipt[] {
  const receipts = read().receipts
  if (!归档号) return receipts
  return receipts.filter((receipt) => receipt.归档号 === 归档号)
}

export function appendArchiveReceipt(receipt: ArchiveReceipt): void {
  const data = read()
  data.receipts.push(receipt)
  write(data)
}

/** 清空归档受理数据（测试与调试用）。 */
export function resetArchiveIntake(): void {
  write({ batches: [], receipts: [] })
}
