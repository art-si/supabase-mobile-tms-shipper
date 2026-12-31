# Project Instructions

- 公共技能统一由 Pro 维护；`.agents/skills` 通过 `pnpm install` / `pnpm exec mobile-pro design --link` 链接到本仓锁定版本的 Pro，不在业务仓另装或复制。来源见 `node_modules/supabase-mobile-pro/skills-lock.json`。先读共享 `mobile-platform`，宿主业务与后端范围仍以本文件为准。
- uni-app/Vapor 实现用 `uniapp`、`project-code-quality` 和 `ponytail`；UI 先用 Apple Design / Impeccable，再用 `break-ui` 检查真实数据边界、`mobile-native` 检查触控/键盘/安全区。按实际目标端适配，并区分 H5、模拟器与真机证据。

- Make shared theme, font, button, and form style changes in the main repository under `supabase-mobile-pro/packages/mobile-core/src`. Use this app’s existing stylesheet and component directories for business-specific styles.
- Before creating, modifying, refactoring, or reviewing source code, read and apply the local `project-code-quality` skill.
- Before working on user-facing pages and components, apply both `professional-ui-quality` and `web-design-guidelines`. Verify touch targets, responsive layout, accessibility, and loading, empty, and error states in a mobile-width browser.
- Review UI against the local `apple-design` skill. For motion and gestures, also read `.agents/references/apple-fluid-interactions.md` in the matching `supabase-mobile-pro` checkout.
- For Supabase work, use the local `supabase` skill and the project-scoped MCP in `.mcp.json`. Verify database changes with focused queries.
- The shipper app follows the Uni-app structure and visual tokens of `supabase-mobile-tms-driver`. Persistent business data comes from the shared Art Supabase TMS database.
- Only the shipper Edge Function calls the service-role RPC. Keep tenant and customer authorization in the database contract. Client builds use a Supabase publishable or legacy anon key.
- Android 和鸿蒙只用 uni-app x Vapor。分别运行 `pnpm build:android` 和 `pnpm build:harmony` 导出原生资源，构建失败时直接报错，不回退到 H5 或 Capacitor。
