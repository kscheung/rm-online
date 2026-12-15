import { defineConfig } from 'vite';

// 相對 base './'：GitHub Pages project site（/rm-online/）同本地 preview
// 都唔使改路徑，之後改 repo 名或搬去自訂 domain 亦唔會爛 link。
export default defineConfig({
  base: './',
});
