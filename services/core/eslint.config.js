import { config } from "@workspace/eslint-config/base"

export default [...config, {
  files: ["**/*.ts"],
  rules: { "no-undef": "off", "no-unused-vars": "off" },
}]
