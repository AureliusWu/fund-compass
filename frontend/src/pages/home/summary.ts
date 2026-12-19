export type Overview = ReturnType<typeof import('../../../tools/overview').loadOverview>
declare const __RANK_OVERVIEW__: Overview
export const overview = typeof __RANK_OVERVIEW__ === 'undefined' ? null : __RANK_OVERVIEW__
