import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

// Los tests son lógica pura (no importan Solid): no hace falta un DOM simulado. Con "node" explícito el plugin
// de Solid 2 compila para servidor; si algún día se prueba un componente, usar "jsdom" o "happy-dom".
export default mergeConfig(viteConfig, defineConfig({ test: { environment: "node" } }));
