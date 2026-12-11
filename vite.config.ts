import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the build works on GitHub Pages (any repo path) and on a custom domain.
export default defineConfig({
  base: './',
  // changes on every build: appended to files in public/ that keep the same name (banners) so browsers re-download them
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  plugins: [react()],
})
