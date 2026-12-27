import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('three-bvh-csg')) return 'vendor-csg'
          if (id.includes('@react-three/drei')) return 'vendor-drei'
          if (id.includes('@react-three/fiber')) return 'vendor-r3f'
          if (id.includes('node_modules/three/') || id.includes('node_modules\\three\\')) {
            return 'vendor-three'
          }
          if (id.includes('lucide-react')) return 'vendor-icons'
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules\\react\\') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules\\react-dom\\') ||
            id.includes('zustand')
          ) {
            return 'vendor-react'
          }
        }
      }
    }
  },
  server: {
    port: 5173,
    strictPort: true
  }
})
