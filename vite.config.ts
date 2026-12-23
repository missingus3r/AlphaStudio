import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";

// Tauri espera un puerto fijo. 1470: AlphaTerm usa 1420, AlphaDisk 1430, AlphaMarkets 1440 y AlphaSavings 1450.
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: { port: 1470, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2022", sourcemap: false },
});
