<script setup lang="ts">
import Glyph from '@/shell/CompassIcon.vue'
import { useOperations } from './operations/useOperations'

const {
  backend, worker, tasks, text, loading, backendLoading, workerLoading, tasksLoading, failed,
  cronResultText, cronReasonText, lastCronAt, lastCronResult, lastAttemptAt, load,
} = useOperations()
</script>

<template>
  <div class="page operations-page">
    <div class="page-body">
      <header>
        <h2>服务与任务状态</h2>
        <button type="button" class="section-link" :disabled="loading" @click="load(true)">
          <Glyph name="refresh" :size="16" />{{ loading ? '检查中' : '重新检查' }}
        </button>
      </header>
      <div v-if="failed" role="status" class="notice">{{ failed }}暂时无法读取。</div>
      <div class="systems">
        <div>
          <div class="sec">后端与数据</div>
          <div v-if="backendLoading" role="status" class="card">正在连接后端…</div>
          <section v-else class="surface status-band">
            <div><span>API</span><b>{{ backend?.status || '不可用' }}</b><em>{{ backend?.version || '—' }}</em></div>
            <div><span>启动时间</span><b>{{ text(backend?.started_at) }}</b></div>
            <div><span>基金全集</span><b>{{ backend?.universe ?? '—' }}</b><em>{{ text(backend?.operations?.universe_artifact?.generated_at) }}</em></div>
            <div><span>指数估值</span><b :class="{ bad: backend?.index_valuation?.usable === false }">{{ backend?.index_valuation ? (backend.index_valuation.usable ? '可用' : '已降级') : '未报告' }}</b><em>{{ text(backend?.index_valuation?.updated) }} · {{ backend?.index_valuation?.age_days ?? '—' }} 天</em></div>
            <div><span>数据库</span><b :class="{ bad: backend?.database?.durable === false }">{{ backend?.database ? (backend.database.durable ? '持久盘' : '临时存储') : '未报告' }}</b><em>{{ backend?.database?.warning || backend?.database?.persistence || '未报告' }}</em></div>
            <div><span>缓存命中率</span><b>{{ backend?.operations?.cache?.hit_rate == null ? '—' : backend.operations.cache.hit_rate + '%' }}</b><em>最旧 {{ backend?.operations?.cache?.oldest_age_hours ?? '—' }} 小时</em></div>
            <div><span>最近决策</span><b>{{ text(backend?.operations?.latest_decision_write) }}</b></div>
            <div><span>最近结算</span><b>{{ text(backend?.operations?.latest_result_settlement) }}</b></div>
          </section>
        </div>
        <div>
          <div class="sec">推送服务</div>
          <div v-if="workerLoading" role="status" class="card">正在读取推送状态…</div>
          <section v-else class="surface status-band">
            <div><span>服务状态</span><b>{{ worker?.status || '不可用' }}</b><em>v{{ worker?.version || '—' }}</em></div>
            <div><span>最近调度</span><b>{{ text(lastCronAt) }}</b></div>
            <div>
              <span>调度结果</span>
              <b :class="{ bad: lastCronResult === 'failed', 'warn-text': lastCronResult === 'skipped' || lastCronResult === 'sent_with_warning' }">{{ cronResultText }}</b>
              <em v-if="cronReasonText">{{ cronReasonText }}</em>
            </div>
            <div><span>发送尝试</span><b>{{ text(lastAttemptAt) }}</b></div>
            <div><span>最近成功</span><b>{{ text(worker?.runtime?.last_success_at) }}</b></div>
            <div><span>今日尝试</span><b>{{ worker?.runtime?.attempt_count ?? '—' }}</b><em>{{ worker?.runtime?.sent_today == null ? '发送状态未知' : worker.runtime.sent_today ? '已发送' : '未发送' }}</em></div>
            <div v-if="worker?.runtime?.last_warning"><span>最近警示</span><b class="warn-text">{{ worker.runtime.last_warning }}</b><em>{{ worker?.runtime?.decision_status || '已降级' }}</em></div>
            <div v-if="worker?.runtime?.last_error"><span>最近错误</span><b class="bad">{{ worker.runtime.last_error }}</b></div>
          </section>
        </div>
      </div>
      <div class="sec">GitHub Actions</div>
      <div v-if="tasksLoading" role="status" class="card">正在读取工作流记录…</div>
      <section v-else class="surface task-band">
        <div v-for="task in tasks" :key="task.id">
          <i :class="{ ok:task.ok, neutral:task.status === 'unknown', failed:task.conclusion === 'failure' }"></i>
          <span>{{ task.label }}<small>{{ task.cadence }}</small></span>
          <b>{{ task.note }}</b>
          <em>{{ task.updatedAt ? new Date(task.updatedAt).toLocaleString('zh-CN', { timeZone:'Asia/Shanghai' }) : '—' }}</em>
          <a :href="task.url" target="_blank" rel="noopener noreferrer" :aria-label="'查看 ' + task.label + ' 的工作流'">查看 <Glyph name="chevron" :size="14" /></a>
        </div>
      </section>
      <p class="tip">工作流时间采用北京时间。手动任务按需运行，未执行时不计为定时任务失败。</p>
    </div>
  </div>
</template>

<style scoped src="./operations/status.css"></style>
