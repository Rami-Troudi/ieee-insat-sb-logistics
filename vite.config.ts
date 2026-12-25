import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    // Files with a fingerprint in their name, apart from the pictures in public/, so browsers may
    // keep them for good.
    assetsDir: "build",
    rollupOptions: {
      output: {
        // These rarely change, so a new version of the app does not download them again.
        manualChunks: { react: ["react", "react-dom", "react-router-dom"], dates: ["luxon"] },
      },
    },
  },
  server: {
    port: 5173,
    host: "127.0.0.1",
    allowedHosts: ["localhost", "127.0.0.1"],
    proxy: {
      "/api": "http://127.0.0.1:" + (process.env.API_PORT ?? "8787"),
    },
  },
});
