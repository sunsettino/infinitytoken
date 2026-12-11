import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the build works on GitHub Pages (any repo path) and on a custom domain.
export default defineConfig({
  base: './',
  plugins: [react()],
})
