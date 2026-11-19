---
name: OpenAPI date strings and runtime validation
description: Generated Zod schemas can model date formats as Date objects even though HTTP JSON carries strings.
---

For date/time fields inside JSON request or response payloads, prefer a string schema with an explicit pattern when the runtime contract expects ISO strings. Orval can generate `z.date()` for OpenAPI `format: date-time` and `z.date()` array items for `format: date`; parsing normal JSON strings then rejects valid HTTP payloads. Keep the API contract, runtime validation, and stored JSONB representation aligned.

**Why:** A server-created measurement provenance response contained valid ISO strings but failed its generated Zod response parse because Orval expected JavaScript `Date` instances.

**How to apply:** Before adding OpenAPI date-formatted fields to JSON bodies, inspect the generated Zod schema and test the serialized request/response shape, not just the TypeScript type.
