import { config } from "@workspace/eslint-config/react-internal"

export default [
  { ignores: ["dist*/**"] },
  ...config,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: { babelOptions: { parserOpts: { plugins: ["jsx"] } } },
      globals: { chrome: "readonly" },
    },
    // The shared Babel rules do not resolve TypeScript scopes or JSX bindings.
    rules: { "no-undef": "off", "no-unused-vars": "off" },
  },
]
