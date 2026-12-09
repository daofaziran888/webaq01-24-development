<template>
  <div class="modal-backdrop" data-testid="archive-intake" @click.self="emit('close')">
    <section class="modal intake-modal" role="dialog" aria-label="归档清单导入与继续受理">
      <header class="intake-head">
        <h3>归档清单导入与继续受理</h3>
        <button class="btn ghost" type="button" data-testid="intake-close" @click="emit('close')">关闭</button>
      </header>

      <!-- 清单导入 -->
      <form class="intake-section" @submit.prevent="submitImport">
        <h4>清单导入</h4>
        <div class="intake-grid">
          <label class="create-field">
            <span>归档号</span>
            <input v-model="form.归档号" data-testid="intake-归档号" placeholder="如 ARCH-0001" />
          </label>
          <label class="create-field">
            <span>来源单位</span>
            <input v-model="form.来源单位" data-testid="intake-来源单位" placeholder="北溪实验站" />
          </label>
          <label class="create-field">
            <span>原测量清单</span>
            <input v-model="form.清单文件" data-testid="intake-清单文件" placeholder="清单文件编号" />
          </label>
        </div>
        <table class="data-table compact">
          <thead>
            <tr>
              <th>档案编号</th>
              <th>样本编号</th>
              <th>检测指标</th>
              <th>分析方法</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, index) in form.items" :key="index">
              <td><input v-model="item.档案编号" :data-testid="`intake-item-档案编号-${index}`" /></td>
              <td><input v-model="item.样本编号" :data-testid="`intake-item-样本编号-${index}`" placeholder="对应样品流转编号" /></td>
              <td><input v-model="item.检测指标" :data-testid="`intake-item-检测指标-${index}`" /></td>
              <td><input v-model="item.分析方法" :data-testid="`intake-item-分析方法-${index}`" /></td>
              <td>
                <button class="link" type="button" @click="form.items.splice(index, 1)">移除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="intake-add-row" @click="addRow">添加条目</button>
          <button class="btn" type="button" data-testid="intake-load-beixi" @click="loadBeixiList">
            载入北溪原测量清单
          </button>
          <button class="btn primary" data-testid="intake-submit" type="submit" :disabled="busy">
            {{ busy ? '办理中…' : '导入清单' }}
          </button>
        </div>
      </form>

      <!-- 继续受理 -->
      <div class="intake-section">
        <h4>继续受理</h4>
        <p class="intake-hint">另一件实际签收后，在原归档号下补办未签收件；已受理件不会重复生成审核。</p>
        <div class="page-actions">
          <select v-model="continueNo" data-testid="continue-select">
            <option value="" disabled>选择归档号</option>
            <option v-for="batch in batches" :key="batch.归档号" :value="batch.归档号">
              {{ batch.归档号 }}（{{ batch.状态 }}）
            </option>
          </select>
          <button
            class="btn primary"
            type="button"
            data-testid="continue-submit"
            :disabled="busy || !continueNo"
            @click="submitContinue"
          >
            继续受理
          </button>
        </div>
      </div>

      <!-- 本次回执 -->
      <div v-if="receipt" class="intake-section" data-testid="intake-receipt">
        <h4>办理回执 {{ receipt.回执编号 }}</h4>
        <p class="intake-hint">
          {{ receipt.阶段 }}｜{{ receipt.时间 }}｜已受理 {{ receipt.已受理数 }} 件｜待签收 {{ receipt.待签收数 }} 件
        </p>
        <table class="data-table compact">
          <thead>
            <tr><th>档案编号</th><th>办理结果</th><th>办理号码</th><th>审核编号</th><th>说明</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in receipt.条目" :key="item.档案编号">
              <td>{{ item.档案编号 }}</td>
              <td>{{ item.办理结果 }}</td>
              <td>{{ item.办理号码 }}</td>
              <td>{{ item.审核编号 || '—' }}</td>
              <td>{{ item.说明 }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 按归档号核查 -->
      <div v-if="view" class="intake-section" data-testid="intake-audit-view">
        <h4>按归档号核查：{{ view.batch.归档号 }}（{{ view.batch.状态 }}）</h4>
        <table class="data-table compact">
          <thead>
            <tr>
              <th>档案编号</th><th>签收状态</th><th>办理结果</th><th>办理号码</th><th>审核编号</th><th>审核当前状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in view.items" :key="item.档案编号" :data-actionable="item.可办理 ? '是' : '否'">
              <td>{{ item.档案编号 }}</td>
              <td>{{ item.签收状态 }}</td>
              <td>{{ item.办理结果 }}</td>
              <td>{{ item.办理号码 }}</td>
              <td>{{ item.审核编号 || '—' }}</td>
              <td>{{ item.审核状态 }}</td>
            </tr>
          </tbody>
        </table>
        <p class="intake-hint">
          已受理件可前往「数据审核」台账按归档号 {{ view.batch.归档号 }} 检索审核编号办理；待签收件未生成审核，不能用作审核结论。
        </p>
        <h5>历史回执</h5>
        <table class="data-table compact">
          <thead>
            <tr><th>回执编号</th><th>阶段</th><th>时间</th><th>已受理</th><th>待签收</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in view.receipts" :key="item.回执编号" data-testid="receipt-row">
              <td>{{ item.回执编号 }}</td>
              <td>{{ item.阶段 }}</td>
              <td>{{ item.时间 }}</td>
              <td>{{ item.已受理数 }}</td>
              <td>{{ item.待签收数 }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-if="message" class="intake-message" data-testid="intake-message">{{ message }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import {
  archiveAuditView,
  continueArchiveIntake,
  receiveArchiveList,
  type ArchiveItemInput,
} from '@/domain/archive'
import { listArchiveBatches, type ArchiveBatch, type ArchiveReceipt } from '@/data/archive-store'

const emit = defineEmits<{ close: []; changed: [] }>()

const busy = ref(false)
const message = ref('')
const batches = ref<ArchiveBatch[]>([])
const continueNo = ref('')
const receipt = ref<ArchiveReceipt | null>(null)
const view = ref<ReturnType<typeof archiveAuditView>>(null)

const form = ref({
  归档号: '',
  来源单位: '北溪实验站',
  清单文件: '',
  items: [] as ArchiveItemInput[],
})

function addRow() {
  form.value.items.push({ 档案编号: '', 样本编号: '', 检测指标: '', 分析方法: '' })
}

/** 北溪实验站原测量清单：LB-ARCH-31 / LB-ARCH-32，按来样关系对应样品流转编号。 */
function loadBeixiList() {
  form.value.来源单位 = '北溪实验站'
  form.value.清单文件 = form.value.清单文件 || 'BX-2026-测量清单'
  form.value.items = [
    { 档案编号: 'LB-ARCH-31', 样本编号: 'SAMPLE-0031', 检测指标: '溶解氧', 分析方法: '碘量法' },
    { 档案编号: 'LB-ARCH-32', 样本编号: 'SAMPLE-0032', 检测指标: '氨氮', 分析方法: '纳氏试剂分光光度法' },
  ]
}

function suggestArchiveNo() {
  form.value.归档号 = `ARCH-${String(batches.value.length + 1).padStart(4, '0')}`
}

function refreshBatches() {
  batches.value = listArchiveBatches()
}

function refreshView(归档号: string) {
  view.value = archiveAuditView(归档号)
}

async function submitImport() {
  busy.value = true
  message.value = ''
  try {
    const result = receiveArchiveList({
      归档号: form.value.归档号,
      来源单位: form.value.来源单位,
      清单文件: form.value.清单文件,
      items: form.value.items.filter((item) => item.档案编号.trim()),
    })
    message.value = result.message
    if (result.ok && result.batch) {
      receipt.value = result.receipt
      continueNo.value = result.batch.归档号
      refreshBatches()
      refreshView(result.batch.归档号)
      emit('changed')
    }
  } finally {
    busy.value = false
  }
}

async function submitContinue() {
  busy.value = true
  message.value = ''
  try {
    const result = continueArchiveIntake(continueNo.value)
    message.value = result.message
    if (result.ok && result.batch) {
      receipt.value = result.receipt
      refreshBatches()
      refreshView(result.batch.归档号)
      emit('changed')
    }
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  refreshBatches()
  suggestArchiveNo()
  addRow()
})
</script>

<style scoped>
.intake-modal {
  width: min(760px, 100%);
}
.intake-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.intake-section {
  border-top: 1px solid var(--border, #d8dee6);
  padding-top: 10px;
  margin-top: 10px;
}
.intake-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.intake-hint {
  color: var(--muted, #64748b);
  font-size: 12px;
}
.intake-message {
  margin-top: 10px;
}
.intake-section input,
.intake-section select {
  max-width: 100%;
}
</style>
