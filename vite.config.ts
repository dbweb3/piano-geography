import { defineConfig } from 'vite';

// `base` is overridable so the same build can be served from a user page
// (https://user.github.io/) or a project page (https://user.github.io/piano-geography/).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { target: 'es2022' },
});
