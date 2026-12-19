<template>
  <router-link class="brand" to="/" aria-label="司南基金首页">
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#106459"/>
      <circle cx="20" cy="20" r="12.8" fill="none" stroke="#9FD2B9" stroke-width="1.2" />
      <path d="M28.3 9.1 16.1 16.9 23.9 23.1Z" fill="#f8db93"/>
      <path d="M11.7 30.9 16.1 16.9 23.9 23.1Z" fill="white"/>
    </svg>
    <span>司南基金</span>
  </router-link>
</template>
<style scoped>
.brand { display:inline-flex; align-items:center; gap:11px; color:var(--ink); font-weight:750; font-size:21px; letter-spacing:1px; text-decoration:none; }
@media(max-width:879px){.brand{font-size:18px;gap:9px}.brand svg{width:31px;height:31px}}
</style>
