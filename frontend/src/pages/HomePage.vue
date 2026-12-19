<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import LocalHoldingGate from '@/components/LocalHoldingGate.vue'
import IndexBar from '@/components/IndexBar.vue'
import Glyph from '@/shell/CompassIcon.vue'
import { tools } from '@/shell/navigation'
import { useBeijingDay } from '@/utils/beijing-day'
import { screenerFreshness } from '@/utils/snapshot-age'
import { TEMPERATURE_DEFINITION } from '@/utils/terminology'
import MarketOverview from './home/MarketOverview.vue'
import RankingCard from './home/RankingCard.vue'
import { overview } from './home/summary'
import { useHome } from './home/useHome'

const HomeActionCenter = defineAsyncComponent(() => import('@/components/HomeActionCenter.vue'))
const now = useBeijingDay()
const stale = computed(() => !overview || screenerFreshness(overview.updated, new Date(now.value)).stale)
const {
  app, watch, ownerAnalysis, hydrating, taskTarget, refreshing, refreshHome, visibleAlerts,
  onMarkAllRead, onDismiss, onMarkOne, combinedTemp, tempTone, tempLabel, watchTemp, dist,
  statusLights, v8Decisions, v8Errors, v8Requested, v8Loading,
} = useHome()
const shortcuts = [
  ...tools.filter(item => ['/compare','/backtest','/portfolio-lab'].includes(item.to)), { to:'/screen?mode=manager', icon:'search', label:'基金经理' } as const,
]
</script>

<template>
  <div class="page home-page">
    <van-pull-refresh v-model="refreshing" @refresh="refreshHome(true)">
      <div class="dashboard">
        <MarketOverview v-if="overview" :data="overview" :stale="stale" />
        <IndexBar class="full" />
        <section class="full" v-if="watch.hasLocalChanges() || ownerAnalysis.qualified || v8Requested > 0">
          <LocalHoldingGate :pending="watch.hasLocalChanges() && !ownerAnalysis.qualified">
            <HomeActionCenter
              :decisions="ownerAnalysis.qualified ? ownerAnalysis.results : v8Decisions"
              :errors="ownerAnalysis.qualified ? [] : v8Errors"
              :requested="ownerAnalysis.qualified ? ownerAnalysis.results.length : v8Requested"
              :loading="ownerAnalysis.qualified ? false : v8Loading"
            />
          </LocalHoldingGate>
        </section>
        <section v-if="visibleAlerts.length" class="surface panel full">
          <header><h2>持仓提醒 · {{ visibleAlerts.length }}</h2>
            <button type="button" class="section-link" @click="onMarkAllRead">全部已读</button>
          </header>
          <article v-for="alert in visibleAlerts" :key="alert.id" class="alert-item">
            <Glyph name="info" :class="alert.level" />
            <button type="button" class="alert-message" @click="onMarkOne(alert.id)">
              <strong>{{ alert.title }}</strong><span>{{ alert.body }}</span>
              <time>{{ new Date(alert.time).toLocaleString('zh-CN') }}</time>
            </button>
            <button type="button" class="icon-button" aria-label="关闭提醒" @click="onDismiss(alert.id)"><Glyph name="close" :size="16" /></button>
          </article>
        </section>
        <RankingCard v-if="overview" :data="overview" :stale="stale" />
        <aside class="side">
          <section class="surface panel">
            <header><h2>常用工具</h2></header>
            <div class="shortcuts">
              <router-link v-for="(link,i) in shortcuts" :key="link.to" :to="link.to">
                <span :class="'tile-' + i"><Glyph :name="link.icon" :size="21" /></span>{{ link.label }}
              </router-link>
            </div>
          </section>
          <section class="surface panel favorites">
            <header>
              <h2>我的自选 <small v-if="watch.items.length">{{ watch.items.length }} 只</small></h2>
              <router-link class="section-link" to="/watch">管理 <Glyph name="chevron" :size="15" /></router-link>
            </header>
            <ul v-if="watch.items.length">
              <li v-for="item in watch.items.slice(0,4)" :key="item.code">
                <router-link :to="'/fund/' + item.code"><strong>{{ item.name || item.code }}</strong>
                  <small v-if="item.name">{{ item.code }}</small><Glyph name="chevron" :size="16" /></router-link>
              </li>
            </ul>
            <div v-else class="empty">
              <div class="empty-icon"><Glyph name="star" :size="26"/></div>
              <template v-if="hydrating">正在读取自选…</template>
              <template v-else-if="watch.localStorageError">本机数据读取失败，请到自选页核对</template>
              <template v-else>
                <strong>还没有自选基金</strong>
                <span>点击基金旁的星标，随时查看动态</span>
                <router-link to="/screen" class="add"><Glyph name="plus" :size="16"/> 添加自选</router-link>
              </template>
            </div>
          </section>
        </aside>
        <section class="surface panel climate">
          <header><h2>市场与自选温度</h2>
            <button class="icon-button" type="button" aria-label="更新市场温度" :disabled="app.tempLoading" @click="app.loadMarketTemp(true)">
              <Glyph name="refresh" :size="17" />
            </button>
          </header>
          <div class="temperature-line">
            <div :class="tempTone"><strong>{{ combinedTemp ?? '—' }}</strong> / 100 <b>{{ tempLabel }}</b></div>
            <span>市场 {{ app.marketTemp?.status === 'unavailable' ? '—' : app.marketTemp?.score ?? '—' }} · 自选 {{ watchTemp ?? '—' }}</span>
          </div>
          <div class="gauge" v-if="combinedTemp != null"><i :style="{ width:combinedTemp + '%' }"></i></div>
          <p>{{ TEMPERATURE_DEFINITION }}</p>
          <p v-if="watchTemp != null">买入 {{ dist['买入'] }} · 定投 {{ dist['定投'] }} · 持有 {{ dist['持有'] }} · 减仓 {{ dist['减仓'] }}</p>
          <div v-for="source in app.marketTemp?.status === 'unavailable' ? [] : app.marketTemp?.sources" :key="source.label" class="source">
            <i :style="{ background:source.color }"></i>{{ source.label }} <b>{{ source.value }}</b> {{ source.detail }}
          </div>
          <p v-if="app.marketTemp?.status === 'unavailable'">市场温度数据暂不可用</p>
          <p v-else-if="app.marketTemp?.updated" :class="{ warn:app.marketTemp.status === 'stale' }">
            {{ app.marketTemp.status === 'stale' ? '历史缓存' : '更新时间' }} {{ new Date(app.marketTemp.updated).toLocaleString('zh-CN') }}
          </p>
        </section>
        <section ref="taskTarget" class="surface panel service">
          <header><h2>运行状态</h2><router-link class="section-link" to="/operations">详情 <Glyph name="chevron" :size="15" /></router-link></header>
          <div v-for="light in statusLights" :key="light.label" class="light" :title="light.detail">
            <i :class="light.state"></i>{{ light.label }}<b>{{ light.text }}</b>
          </div>
        </section>
      </div>
    </van-pull-refresh>
  </div>
</template>
<style scoped src="./home/home.css"></style>
