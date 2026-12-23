import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // React Three Fiber is an imperative renderer: cameras, shader uniforms and
      // Three.js objects are intentionally mutated every frame inside `useFrame`.
      'react-hooks/immutability': 'off',
    },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'docs/**', '.workbuddy-ai/**']),
]);
