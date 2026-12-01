---
inclusion: always
---

# Security and privacy rules

- The AI never writes code. It returns JSON that must pass the Zod schema.
- Never use `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML`.
- Treat every outside input as untrusted: AI output, share links, order codes, imported files, backups. Validate, size-limit and strip unknown keys before use.
- The AI sees only the user's words and the stack structure, never the records. Photo to Stack is the only exception and asks for consent every time.
- No accounts. Each device has an anonymous random token used only for rate limiting.
- The Lambda stores nothing and does not log prompt text.
- Share links carry only stack structure. Order-form links carry only the catalog and the owner's chosen contact number. Tell the owner their number will be visible before sharing.
- Never auto-send a message. The user always taps Send in WhatsApp.
- A Content Security Policy blocks outside scripts and inline script execution.
- Never commit secrets. AWS keys live only in the Lambda environment, never in the frontend.
- Never add `.kiro/` or any of its sub-folders to `.gitignore`.
