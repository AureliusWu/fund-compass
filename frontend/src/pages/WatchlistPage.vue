<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import { colorOf } from '@/utils/format'
import Icon from '@/components/Icon.vue'
import Glyph from '@/shell/CompassIcon.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import WatchlistDecisionBoard from '@/components/watchlist/WatchlistDecisionBoard.vue'
import OwnerSessionPanel from '@/components/OwnerSessionPanel.vue'
import OwnerSyncPanel from '@/components/OwnerSyncPanel.vue'
import HoldingEditor from '@/components/HoldingEditor.vue'
import { estimateTrustText, WATCH_SECTIONS } from '@/utils/presentation'
import { useWatchlistData } from './watchlist/useWatchlistData'

const workspaceOpened = ref(false)
const OwnerWorkspacePanel = defineAsyncComponent(() => import('@/components/OwnerWorkspacePanel.vue'))
const OwnerAnalysisPanel = defineAsyncComponent(() => import('@/components/OwnerAnalysisPanel.vue'))
const router = useRouter()
const {
  watch, rows, estimates, loading, refreshing, decisionsLoading, decisionFilter, decisionSort, decisionRows,
  showSync, token, editingCode, editDisabled, holdingCaption, estimateText, displayChange, estimateMeta,
  refresh, remove, importShow, importQuery, importResults, importLoading, importError, onImportInput, doImport,
  saveToken, changeLegacySync, upload, download,
} = useWatchlistData()
</script>

<template>
  <div class="page watch-page">
    <header class="watch-head">
      <h2>自选基金 <small v-if="watch.items.length">{{ watch.items.length }} 只</small></h2>
      <button type="button" class="icon-button" aria-label="我的资产" title="我的资产" @click="router.push('/assets')"><Glyph name="assets" :size="19"/></button>
      <button type="button" class="icon-button" aria-label="刷新估值与决策" title="刷新" :disabled="refreshing" @click="refreshing = true; refresh()"><Glyph name="refresh" :size="18"/></button>
      <button type="button" class="action-btn" aria-label="添加基金" :disabled="editDisabled" @click="importShow = true"><Glyph name="plus" :size="17"/> 添加基金</button>
    </header>
    <van-pull-refresh v-model="refreshing" @refresh="refresh">
      <div class="page-body">
        <details class="workspace surface" @toggle="workspaceOpened ||= ($event.target as HTMLDetailsElement).open">
          <summary>
            <Glyph name="folder" :size="20"/>
            <strong>账户与同步</strong><span>{{ watch.localStatus }}</span><Glyph name="down" :size="16" />
          </summary>
          <div class="account-panels">
            <OwnerSessionPanel />
            <OwnerWorkspacePanel v-if="workspaceOpened" />
            <OwnerSyncPanel />
            <OwnerAnalysisPanel v-if="workspaceOpened" />
            <button type="button" class="section-link" aria-label="同步自选" @click="showSync = true">旧版 Gist 同步设置 <Glyph name="chevron" :size="16"/></button>
          </div>
        </details>
        <p v-if="watch.localStorageError" class="local-storage-error" role="alert">本机记录无法安全读取，编辑已暂停。原存储未覆盖，请先检查浏览器存储或恢复备份。</p>
        <p v-if="watch.hasLocalChanges()" class="local-workcopy" role="status">
          {{ watch.localStatus }}。现有私人决策基于上次确认的云端状态，本地修改不表示旧快照已更新。
        </p>
        <EmptyPanel v-if="!loading && !watch.items.length && !watch.localStorageError" icon="star" title="还没有自选基金"
          message="从排行选择基金，或直接搜索名称和代码。加入自选后可录入持仓、查看估值和核对记录。">
          <button type="button" class="action-btn" @click="router.push('/screen')">浏览基金排行 <Glyph name="arrow" :size="16"/></button>
          <button type="button" class="section-link" :disabled="editDisabled" @click="importShow = true">搜索添加</button>
        </EmptyPanel>
        <template v-if="watch.items.length">
          <div class="sec">{{ WATCH_SECTIONS[0] }}</div>
          <WatchlistDecisionBoard
            v-model:filter="decisionFilter"
            v-model:sort="decisionSort"
            :rows="decisionRows"
            :total="watch.items.length"
            :loading="decisionsLoading"
            @open="router.push('/fund/' + $event)"
          />

          <div class="sec estimate-sec">
            <span>{{ WATCH_SECTIONS[1] }}</span>
            <small>QDII 的最新正式净值与下一净值估算分开标注</small>
          </div>
        </template>
        <div v-if="loading" class="estimate-list skeleton-list"><van-skeleton title :row="6" /></div>
        <section v-else-if="watch.items.length" class="estimate-list">
          <van-swipe-cell v-for="item in watch.items" :key="item.code">
            <article class="estimate-row">
              <div class="fund-name">
                <button class="open-fund" type="button" @click="router.push('/fund/' + item.code)"><b>{{ rows[item.code]?.name || item.name || item.code }}</b><span>{{ item.code }} · {{ rows[item.code]?.type || '基金' }}</span></button>
                <small>{{ holdingCaption(item.code) }}</small>
                <button type="button" class="holding-entry" :disabled="editDisabled" :aria-label="'管理 ' + item.code + ' 的持仓'" @click.stop="editingCode = item.code">管理持仓</button>
                <button type="button" class="remove-link" :disabled="editDisabled" :aria-label="'移除 ' + item.code" @click="remove(item.code)">移除</button>
              </div>
              <div class="estimate-value">
                <strong :style="{ color: colorOf(displayChange(item.code)) }">{{ estimateText(item.code) }}</strong>
                <span>{{ estimateMeta(item.code) }}</span>
                <em v-if="['holdings_model', 'overseas_model'].includes(estimates[item.code]?.kind || '')" class="trust-line">{{ estimateTrustText(estimates[item.code]) }}</em>
              </div>
            </article>
            <template #right><van-button square type="danger" text="移除" class="remove-button" :disabled="editDisabled" @click="remove(item.code)" /></template>
          </van-swipe-cell>
        </section>
      </div>
    </van-pull-refresh>

    <van-popup
      v-model:show="showSync"
      class="sync-popup"
      position="bottom"
      round
      :z-index="3000"
      :safe-area-inset-bottom="true"
      :style="{ padding: '18px', paddingBottom: 'calc(78px + env(safe-area-inset-bottom))', maxHeight: '80vh', overflowY: 'auto' }"
    >
      <div class="popup-title">旧版 Gist 同步<button type="button" class="icon-button" aria-label="关闭" @click="showSync = false"><Glyph name="close" /></button></div>
      <p class="sync-disclosure">旧版 Gist 会上传全部自选和账户持仓，默认关闭。保存 Token 不等于授权上传；新版同步请关闭此弹窗后，在自选页使用“私人自选同步”面板。两种授权互不替代。</p>
      <p v-if="watch.authorityState !== 'legacy'" class="sync-disclosure" role="status">本机工作区启用后，旧版 Gist 不再读取或写入；保留的旧两槽只作恢复线索，不是当前工作副本。</p>
      <van-field v-model="token" type="password" label="Token" placeholder="GitHub Gist Token" />
      <van-cell title="明确启用旧版 Gist 同步"><template #right-icon><van-switch :model-value="watch.legacySyncEnabled" :disabled="watch.authorityState !== 'legacy'" aria-label="明确启用旧版 Gist 同步" @update:model-value="changeLegacySync" /></template></van-cell>
      <div class="sync-status">{{ watch.syncing ? '旧版同步中' : watch.lastSync ? '上次旧版备份 ' + new Date(watch.lastSync).toLocaleString() : '尚无旧版同步记录' }}</div>
      <div class="sync-actions">
        <van-button size="small" @click="saveToken">保存</van-button>
        <van-button size="small" type="primary" :disabled="watch.authorityState !== 'legacy' || !watch.legacySyncEnabled || !watch.hasToken || watch.syncing" @click="upload">上传全部</van-button>
        <van-button size="small" type="primary" plain :disabled="watch.authorityState !== 'legacy' || !watch.legacySyncEnabled || !watch.hasToken || watch.syncing" @click="download">下载合并</van-button>
      </div>
    </van-popup>
    <HoldingEditor v-if="editingCode" :code="editingCode" :name="rows[editingCode]?.name || watch.items.find(item => item.code === editingCode)?.name || undefined" @close="editingCode = ''" />

    <van-popup v-model:show="importShow" position="bottom" :z-index="3000" round :safe-area-inset-bottom="true" :style="{ padding: '18px', paddingBottom: '66px', maxHeight: '70vh' }">
      <div class="popup-title">添加基金<button type="button" class="icon-button" aria-label="关闭" @click="importShow = false"><Glyph name="close" /></button></div>
      <van-field v-model="importQuery" aria-label="基金名称或代码" placeholder="输入代码或名称" clearable @update:model-value="onImportInput">
        <template #left-icon><Icon name="mirror" :size="16" color="var(--teal)" /></template>
      </van-field>
      <div class="import-results" role="region" aria-label="搜索结果">
        <van-loading v-if="importLoading" class="import-loading" aria-label="搜索中" />
        <div v-else-if="importError" role="alert" class="import-error">{{ importError }}
          <button type="button" class="section-link" @click="onImportInput">重试</button>
          <button type="button" class="section-link" @click="router.push({ path:'/screen', query:{q:importQuery.trim()} })">查排行</button>
        </div>
        <van-empty v-else-if="importQuery.trim() && !importResults.length" description="没有可添加的基金" image-size="56" />
        <van-cell v-for="fund in importResults" :key="fund.code" :title="fund.name" :label="fund.code + ' · ' + (fund.type || '')" :disabled="editDisabled" is-link @click="doImport(fund.code, fund.name)" />
      </div>
    </van-popup>
  </div>
</template>


<style scoped src="./watchlist/watchlist.css"></style>
