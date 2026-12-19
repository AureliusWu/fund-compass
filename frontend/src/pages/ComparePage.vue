<script setup lang="ts">
import EmptyPanel from '@/components/EmptyPanel.vue'
import Chart from '@/components/Chart.vue'
import Glyph from '@/shell/CompassIcon.vue'
import { useComparison } from './compare/useComparison'

const { keyword, error, readError, available, selected, shortcuts, customCodes, addCode, toggle,
  cols, headers, rows, alignedNav, navOption } = useComparison()
</script>

<template>
  <div class="page compare-page">
    <div class="page-body">
      <section class="card">
        <header><h2>选择对比基金</h2><span>已选 {{ selected.length }} / 3</span></header>
        <form @submit.prevent="addCode">
          <input :value="keyword" @input="keyword = ($event.target as HTMLInputElement).value; error = ''"
            type="text" aria-label="基金代码" placeholder="输入 6 位基金代码" inputmode="numeric" autocomplete="off" />
          <button class="action-btn" type="submit" :disabled="!keyword.trim()"><Glyph name="plus" :size="17" />加入对比</button>
        </form>
        <p role="alert" v-if="error">{{ error }}</p>
        <p v-if="!available" class="tip">{{ readError ? '本机自选读取失败，可继续使用公开基金代码。' : '本机自选尚未核定，可输入公开基金代码。' }}</p>
        <div class="picks" v-if="shortcuts.length || customCodes.length" role="group" aria-label="切换对比基金">
          <button type="button" v-for="it in shortcuts" :key="it.code" class="pick" :aria-pressed="selected.includes(it.code)"
            :class="{ on: selected.includes(it.code) }" @click="toggle(it.code)">{{ it.name || it.code }}</button>
          <button type="button" v-for="code in customCodes" :key="code" class="pick on" :aria-label="'移出对比 ' + code"
            @click="toggle(code)">{{ code }} <Glyph name="close" :size="15"/></button>
        </div>
      </section>
      <EmptyPanel v-if="!selected.length" icon="compare" title="并排比较 2 至 3 只基金"
        message="输入基金代码或点选自选基金，比较同一时段的净值走势、收益与风险指标。">
        <button type="button" class="section-link" @click="$router.push('/screen')">查看基金排行 <Glyph name="arrow" :size="16"/></button>
      </EmptyPanel>
      <div v-if="cols.length < selected.length" role="status" class="nav-note">正在加载所选基金…</div>
      <template v-if="headers.length">
        <div class="sec">净值走势（首日归一）</div>
        <div class="card">
          <Chart v-if="alignedNav.dates.length" :option="navOption" label="所选基金共同日期净值走势" height="285px" />
          <van-empty v-else description="所选基金暂无共同净值日期" image-size="55" />
          <div class="nav-note">仅使用所选基金的共同净值日期，不前向填充。最多展示最近 250 个观测日 · {{ alignedNav.dates.length }} 个观测</div>
        </div>
        <div class="sec">指标对比</div>
        <div class="surface cmp">
          <table>
            <thead><tr><th aria-label="指标"></th><th scope="col" v-for="(h,i) in headers" :key="cols[i]">{{ h }}</th></tr></thead>
            <tbody>
              <tr v-for="r in rows" :key="r.label">
                <td class="rl" role="rowheader">{{ r.label }}</td>
                <td v-for="(v, i) in r.vals" :key="i">{{ v }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="./compare/compare.css"></style>
