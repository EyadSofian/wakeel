# Third-party notices

This file lists third-party work in this repository. CLAUDE.md §9: reused MIT or Apache-2.0 code is added here in the same pull request, with its source URL, commit and licence; `pnpm licences` fails CI on GPL, AGPL, LGPL, SSPL, FSL, BUSL and unknown licences.

## Code copied into this repository

None. Concepts studied in other projects (research report §5) were reimplemented; no code, assets, layouts or text were copied. Restricted projects (Botpress v12, Typebot, Dify, Hexabot, n8n, Flowise `enterprise/`, LLMz) are not vendored or cloned.

## Assets shipped with the Studio

| Asset | Licence | Source | Used for |
|---|---|---|---|
| IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono (weights 400, 500, 600) | SIL Open Font License 1.1 | https://github.com/IBM/plex, packaged by @fontsource | Studio type (design system §2.2) |
| Almarai (weights 400, 700, 800), Plus Jakarta Sans (weights 400, 500, 600) | SIL Open Font License 1.1 | https://fonts.google.com/specimen/Almarai, https://github.com/tokotype/PlusJakartaSans, packaged by @fontsource | Engosoft's brand type on the demo chat page |
| Lucide icons | ISC | https://lucide.dev | Studio icons (design system §2.3) |
| Channel marks: WhatsApp, Instagram, Messenger, Telegram, Viber, Chatwoot (path data only, in `apps/studio/src/routes/auth/channel-marks.ts`) | CC0-1.0 (icon data); each mark is a trademark of its owner | https://github.com/simple-icons/simple-icons, tag 16.39.0, commit `bc45c48635e9d453cae891be6f68c1cd665a383b`, `icons/<name>.svg` | The channel strip on the sign-in brand panel (ADR-100) |
| App marks: Odoo, Google Sheets, Zoho (path data only, in `apps/studio/src/agents/cards/app-paths.ts`) | CC0-1.0 (icon data); each mark is a trademark of its owner | https://github.com/simple-icons/simple-icons, tag 16.39.0, commit `bc45c48635e9d453cae891be6f68c1cd665a383b`, `icons/<name>.svg` | The logos on the Integrations page and connector cards (ADR-140) |
| Product logos (`apps/studio/public/product-logos`), all but those in the next two rows; some recoloured to stay legible on white | CC0-1.0 (icon data); each mark is a trademark of its owner | https://github.com/simple-icons/simple-icons, 16.39.0 | Integrations catalogue (ADR-143) |
| Product logos: Anthropic, OpenAI, Google Gemini, Cohere, Hugging Face, Microsoft Dynamics | MIT; each mark is a trademark of its owner | https://github.com/lobehub/lobe-icons, 1.107.0 | Models and Integrations (ADR-143) |
| Product logos: Slack, Microsoft Teams, Salesforce, Excel, SharePoint, Attio, Front, Twilio | MIT; each mark is a trademark of its owner | https://github.com/pheralb/svgl | Integrations catalogue (ADR-143) |

## Development infrastructure (not distributed)

Container images used by `docker-compose.yml` and the tests: pgvector/pgvector (PostgreSQL License, pgvector MIT), Redis 7.2 (BSD-3-Clause), RustFS (Apache-2.0).

The adherence workflow uses [actions/upload-artifact](https://github.com/actions/upload-artifact)
at commit `ea165f8d65b6e75b540449e92b4886f43607fa02` (v4.6.2), MIT, copyright
GitHub, Inc. and contributors. Its source is executed as a pinned CI action, not copied or shipped.

## Installed packages

<!-- BEGIN GENERATED: pnpm licences --write -->

588 packages installed by `pnpm install` (runtime and development), not counting platform builds.

### MIT (425)

- @acemir/cssom 0.9.33
- @azure-rest/core-client 2.9.0 — https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/core/core-client-rest/
- @azure/abort-controller 2.2.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/abort-controller/README.md
- @azure/core-auth 1.11.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/core-auth/README.md
- @azure/core-client 1.11.2 — https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/core/core-client/
- @azure/core-lro 2.7.2 — https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/core/core-lro/README.md
- @azure/core-paging 1.7.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/core-paging/README.md
- @azure/core-process 1.0.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/core-process
- @azure/core-rest-pipeline 1.25.1 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/core-rest-pipeline/README.md
- @azure/core-tracing 1.4.0 — https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/core/core-tracing/README.md
- @azure/core-util 1.14.0 — https://github.com/Azure/azure-sdk-for-js/blob/main/sdk/core/core-util/
- @azure/identity 4.14.1 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/identity/identity/README.md
- @azure/keyvault-common 2.1.1 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/keyvault/keyvault-common/README.md
- @azure/keyvault-keys 4.11.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/keyvault/keyvault-keys/README.md
- @azure/logger 1.4.0 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/logger/README.md
- @azure/msal-browser 5.32.0
- @azure/msal-common 16.18.1
- @azure/msal-node 7.2.5
- @babel/helper-string-parser 7.29.14 — https://babel.dev/docs/en/next/babel-helper-string-parser
- @babel/helper-validator-identifier 7.29.7
- @babel/parser 7.29.14 — https://babel.dev/docs/en/next/babel-parser
- @babel/runtime 7.29.17 — https://babel.dev/docs/en/next/babel-runtime
- @babel/types 7.29.14 — https://babel.dev/docs/en/next/babel-types
- @bcoe/v8-coverage 1.0.2
- @better-auth/core 1.7.23 — https://www.better-auth.com
- @better-auth/drizzle-adapter 1.7.23 — https://www.better-auth.com/docs/adapters/drizzle
- @better-auth/kysely-adapter 1.7.23 — https://www.better-auth.com/docs/adapters/kysely
- @better-auth/memory-adapter 1.7.23 — https://www.better-auth.com
- @better-auth/mongo-adapter 1.7.23 — https://www.better-auth.com/docs/adapters/mongodb
- @better-auth/prisma-adapter 1.7.23 — https://www.better-auth.com/docs/adapters/prisma
- @better-auth/telemetry 1.7.23 — https://www.better-auth.com
- @better-auth/utils 0.5.1
- @better-fetch/fetch 1.3.3
- @cfworker/json-schema 4.1.8 — https://github.com/cfworker/cfworker/tree/master/packages/json-schema/README.md
- @fastify/ajv-compiler 4.0.7 — https://github.com/fastify/ajv-compiler#readme
- @fastify/deepmerge 3.2.4 — https://github.com/fastify/deepmerge#readme
- @fastify/error 4.2.1 — https://github.com/fastify/fastify-error#readme
- @fastify/fast-json-stringify-compiler 5.2.0 — https://github.com/fastify/fast-json-stringify-compiler#readme
- @fastify/forwarded 3.1.2 — https://github.com/fastify/forwarded#readme
- @fastify/merge-json-schemas 0.2.2 — https://github.com/fastify/merge-json-schemas#readme
- @fastify/proxy-addr 5.1.2 — https://github.com/fastify/proxy-addr#readme
- @floating-ui/core 1.8.0 — https://floating-ui.com
- @floating-ui/dom 1.8.0 — https://floating-ui.com
- @floating-ui/react-dom 2.1.9 — https://floating-ui.com/docs/react-dom
- @floating-ui/utils 0.2.12 — https://floating-ui.com
- @ioredis/commands 2.0.0 — https://github.com/ioredis/commands
- @jitl/quickjs-ffi-types 0.32.0
- @jitl/quickjs-wasmfile-release-sync 0.32.0
- @jridgewell/gen-mapping 0.3.13 — https://github.com/jridgewell/sourcemaps/tree/main/packages/gen-mapping
- @jridgewell/remapping 2.3.5 — https://github.com/jridgewell/sourcemaps/tree/main/packages/remapping
- @jridgewell/resolve-uri 3.1.3
- @jridgewell/sourcemap-codec 1.6.0 — https://github.com/jridgewell/sourcemaps/tree/main/packages/sourcemap-codec
- @jridgewell/trace-mapping 0.3.31 — https://github.com/jridgewell/sourcemaps/tree/main/packages/trace-mapping
- @js-sdsl/ordered-map 4.4.2 — https://js-sdsl.org
- @kwsites/file-exists 1.1.1
- @langchain/anthropic 1.6.8 — https://github.com/langchain-ai/langchainjs/tree/main/libs/providers/langchain-anthropic/
- @langchain/core 1.5.4 — https://github.com/langchain-ai/langchainjs/tree/main/langchain-core/
- @langchain/google-genai 2.3.9 — https://github.com/langchain-ai/langchainjs/tree/main/libs/providers/langchain-google-genai/
- @langchain/langgraph 1.7.7
- @langchain/langgraph-checkpoint 1.2.3
- @langchain/langgraph-sdk 1.17.0
- @langchain/openai 1.8.7 — https://github.com/langchain-ai/langchainjs/tree/main/libs/providers/langchain-openai/
- @langchain/protocol 0.0.21
- @mongodb-js/saslprep 1.6.7 — https://github.com/mongodb-js/devtools-shared/tree/main/packages/saslprep
- @noble/ciphers 2.4.0 — https://paulmillr.com/noble/
- @noble/hashes 2.4.0 — https://paulmillr.com/noble/
- @oxc-project/types 0.156.0 — https://oxc.rs
- @parcel/watcher 2.6.0
- @pinojs/redact 0.4.0 — https://github.com/pinojs/redact#readme
- @pkgjs/parseargs 0.11.0 — https://github.com/pkgjs/parseargs#readme
- @radix-ui/number 1.1.3 — https://radix-ui.com/primitives
- @radix-ui/primitive 1.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-arrow 1.1.17 — https://radix-ui.com/primitives
- @radix-ui/react-collection 1.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-compose-refs 1.1.5 — https://radix-ui.com/primitives
- @radix-ui/react-context 1.3.0 — https://radix-ui.com/primitives
- @radix-ui/react-dialog 1.3.1 — https://radix-ui.com/primitives
- @radix-ui/react-direction 1.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-dismissable-layer 1.2.1 — https://radix-ui.com/primitives
- @radix-ui/react-focus-guards 1.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-focus-scope 1.3.1 — https://radix-ui.com/primitives
- @radix-ui/react-id 1.1.4 — https://radix-ui.com/primitives
- @radix-ui/react-popper 1.4.0 — https://radix-ui.com/primitives
- @radix-ui/react-portal 1.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-presence 1.1.11 — https://radix-ui.com/primitives
- @radix-ui/react-primitive 2.2.0 — https://radix-ui.com/primitives
- @radix-ui/react-select 2.4.1 — https://radix-ui.com/primitives
- @radix-ui/react-slot 1.5.0 — https://radix-ui.com/primitives
- @radix-ui/react-use-callback-ref 1.1.5 — https://radix-ui.com/primitives
- @radix-ui/react-use-controllable-state 1.3.0 — https://radix-ui.com/primitives
- @radix-ui/react-use-effect-event 0.0.5 — https://radix-ui.com/primitives
- @radix-ui/react-use-layout-effect 1.1.4 — https://radix-ui.com/primitives
- @radix-ui/react-use-rect 1.1.4 — https://radix-ui.com/primitives
- @radix-ui/react-use-size 1.1.5 — https://radix-ui.com/primitives
- @radix-ui/react-visually-hidden 1.2.13 — https://radix-ui.com/primitives
- @radix-ui/rect 1.1.3 — https://radix-ui.com/primitives
- @rolldown/pluginutils 1.1.1 — https://github.com/rolldown/plugins/tree/main/packages/pluginutils#readme
- @stablelib/base64 1.0.1 — https://github.com/StableLib/stablelib/tree/master/packages/base64
- @standard-schema/spec 1.1.0 — https://standardschema.dev
- @tailwindcss/cli 4.3.5 — https://tailwindcss.com
- @tailwindcss/node 4.3.5 — https://tailwindcss.com
- @tailwindcss/oxide 4.3.5
- @tailwindcss/oxide-wasm32-wasi 4.3.5
- @tailwindcss/vite 4.3.5 — https://tailwindcss.com
- @tanstack/history 1.162.5 — https://tanstack.com/router
- @tanstack/query-core 5.105.0 — https://tanstack.com/query
- @tanstack/react-query 5.105.0 — https://tanstack.com/query
- @tanstack/react-router 1.170.46 — https://tanstack.com/router
- @tanstack/react-store 0.11.2 — https://tanstack.com/store
- @tanstack/router-core 1.171.39 — https://tanstack.com/router
- @tanstack/store 0.11.2 — https://tanstack.com/store
- @testcontainers/postgresql 12.2.1 — https://github.com/testcontainers/testcontainers-node#readme
- @testcontainers/redis 12.2.1 — https://github.com/testcontainers/testcontainers-node#readme
- @types/chai 5.2.3 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/chai
- @types/d3-color 3.1.3 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-color
- @types/d3-drag 3.0.7 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-drag
- @types/d3-interpolate 3.0.4 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-interpolate
- @types/d3-selection 3.0.12 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-selection
- @types/d3-transition 3.0.9 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-transition
- @types/d3-zoom 3.0.9 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-zoom
- @types/deep-eql 4.0.2 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/deep-eql
- @types/docker-modem 3.0.6 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/docker-modem
- @types/dockerode 4.0.2 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/dockerode
- @types/estree 1.0.10 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/estree
- @types/json-schema 7.0.15 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/json-schema
- @types/node 18.19.130 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node
- @types/node 22.20.5 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node
- @types/pg 8.23.1 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/pg
- @types/react 19.3.0 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react
- @types/react-dom 19.3.0 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react-dom
- @types/readable-stream 4.0.25 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/readable-stream
- @types/ssh2 0.5.52 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ssh2
- @types/ssh2 1.15.6 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ssh2
- @types/ssh2-streams 0.1.13 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ssh2-streams
- @types/trusted-types 2.0.7 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/trusted-types
- @types/turndown 5.0.6 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/turndown
- @types/webidl-conversions 7.0.3 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/webidl-conversions
- @types/whatwg-url 13.0.0 — https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/whatwg-url
- @typespec/ts-http-runtime 0.3.11 — https://github.com/Azure/azure-sdk-for-js/tree/main/sdk/core/ts-http-runtime/README.md
- @vitejs/plugin-react 6.3.0 — https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react#readme
- @vitest/coverage-v8 5.1.0 — https://vitest.dev/guide/coverage
- @vitest/istanbul-lib-coverage 2.1.0 — https://vitest.dev/
- @vitest/istanbul-lib-report 2.1.0 — https://vitest.dev
- @vitest/mocker 5.1.0 — https://github.com/vitest-dev/vitest/tree/main/packages/mocker
- @vitest/spy 5.1.0 — https://vitest.dev/api/mock
- @xyflow/react 12.12.0 — https://reactflow.dev
- @xyflow/system 0.0.83
- abort-controller 3.0.0 — https://github.com/mysticatea/abort-controller#readme
- abstract-logging 2.0.1 — https://github.com/jsumners/abstract-logging#readme
- acorn 8.19.0 — https://github.com/acornjs/acorn
- agent-base 7.1.4
- ajv 8.20.0 — https://ajv.js.org
- ajv-formats 3.0.1 — https://github.com/ajv-validator/ajv-formats#readme
- ansi-regex 5.0.1
- ansi-regex 6.6.0
- ansi-styles 4.3.0
- ansi-styles 6.2.3
- archiver 7.0.1 — https://github.com/archiverjs/node-archiver
- archiver-utils 5.0.2 — https://github.com/archiverjs/archiver-utils#readme
- aria-hidden 1.2.6 — https://github.com/theKashey/aria-hidden#readme
- asn1 0.2.6
- assertion-error 2.0.1
- ast-v8-to-istanbul 1.0.8 — https://github.com/AriPerkkio/ast-v8-to-istanbul
- async 3.2.6 — https://caolan.github.io/async/
- async-lock 1.5.0 — https://github.com/rogierschouten/async-lock
- atomic-sleep 1.0.0 — https://github.com/davidmarkclements/atomic-sleep#readme
- avvio 9.3.1 — https://github.com/fastify/avvio#readme
- aws-ssl-profiles 1.1.2
- balanced-match 1.0.2 — https://github.com/juliangruber/balanced-match
- base64-js 1.5.1 — https://github.com/beatgammit/base64-js
- better-auth 1.7.23 — https://better-auth.com
- better-call 1.4.5
- bl 4.1.0 — https://github.com/rvagg/bl
- bl 6.1.6 — https://github.com/rvagg/bl
- bowser 2.15.0 — https://github.com/bowser-js/bowser
- brace-expansion 2.1.8 — https://github.com/juliangruber/brace-expansion
- buffer 5.7.1 — https://github.com/feross/buffer
- buffer 6.0.3 — https://github.com/feross/buffer
- buffer-crc32 1.0.0 — https://github.com/brianloveswords/buffer-crc32
- buildcheck 0.0.7
- bullmq 6.7.6 — https://bullmq.io/
- bundle-name 4.1.1
- byline 5.0.0 — https://github.com/jahewson/node-byline
- chai 6.3.0 — http://chaijs.com
- classcat 5.0.5
- color-convert 2.0.1
- color-name 1.1.4 — https://github.com/colorjs/color-name
- compress-commons 6.0.2 — https://github.com/archiverjs/node-compress-commons
- cookie 2.0.2
- cookie-es 3.1.1
- core-util-is 1.0.3
- cpu-features 0.0.10
- crc32-stream 6.0.0 — https://github.com/archiverjs/node-crc32-stream
- cron-parser 5.10.4
- cross-spawn 7.0.6 — https://github.com/moxystudio/node-cross-spawn
- csstype 3.2.3
- debug 4.4.3
- default-browser 5.5.1
- default-browser-id 5.0.1
- define-lazy-prop 3.0.0
- defu 6.1.7
- dequal 2.0.3
- detect-node-es 1.1.0 — https://github.com/thekashey/detect-node
- docker-compose 1.5.0 — https://pdmlab.github.io/docker-compose/
- dom-serializer 2.0.0
- dom-serializer 3.1.1
- eastasianwidth 0.2.0
- emoji-regex 8.0.0 — https://mths.be/emoji-regex
- emoji-regex 9.2.2 — https://mths.be/emoji-regex
- end-of-stream 1.4.5 — https://github.com/mafintosh/end-of-stream
- enhanced-resolve 5.27.0 — https://github.com/webpack/enhanced-resolve#readme
- es-module-lexer 2.3.2 — https://github.com/guybedford/es-module-lexer#readme
- esbuild 0.28.2
- escalade 3.2.0
- estree-walker 3.0.3
- event-target-shim 5.0.1 — https://github.com/mysticatea/event-target-shim
- eventemitter3 4.0.7
- eventemitter3 5.0.4
- events 3.3.0
- eventsource-parser 3.1.1 — https://github.com/rexxars/eventsource-parser#readme
- fast-decode-uri-component 1.0.1 — https://github.com/delvedor/fast-decode-uri-component#readme
- fast-deep-equal 3.1.3 — https://github.com/epoberezkin/fast-deep-equal#readme
- fast-fifo 1.3.2 — https://github.com/mafintosh/fast-fifo
- fast-json-stringify 7.3.5 — https://github.com/fastify/fast-json-stringify#readme
- fast-querystring 1.1.2
- fastify 5.12.8 — https://fastify.dev/
- fdir 6.5.0 — https://github.com/thecodrr/fdir#readme
- find-my-way 9.10.0 — https://github.com/delvedor/find-my-way#readme
- framer-motion 14.13.0
- fs-constants 1.0.0 — https://github.com/mafintosh/fs-constants
- generate-function 2.3.1 — https://github.com/mafintosh/generate-function
- get-nonce 1.0.1 — https://github.com/theKashey/get-nonce
- get-port 5.1.1
- html-escaper 3.0.3 — https://github.com/WebReflection/html-escaper
- htmlparser2 10.1.0
- http-proxy-agent 7.0.2
- https-proxy-agent 7.0.6
- iconv-lite 0.7.3 — https://github.com/pillarjs/iconv-lite
- ioredis 6.0.0
- ipaddr.js 2.5.0
- is-docker 3.0.0
- is-extglob 2.1.1 — https://github.com/jonschlinkert/is-extglob
- is-fullwidth-code-point 3.0.0
- is-glob 4.0.3 — https://github.com/micromatch/is-glob
- is-in-ssh 1.0.0
- is-inside-container 1.0.0
- is-network-error 1.3.2
- is-property 1.0.2
- is-stream 2.0.1
- is-wsl 3.1.1
- isarray 1.0.0 — https://github.com/juliangruber/isarray
- jiti 2.7.0
- jose 6.2.17 — https://github.com/panva/jose
- js-md4 0.3.2 — https://github.com/emn178/js-md4
- js-tiktoken 1.0.21
- js-tokens 10.0.0
- json-schema-ref-resolver 3.0.1 — https://github.com/fastify/json-schema-ref-resolver#readme
- json-schema-to-ts 3.1.1 — https://github.com/ThomasAribart/json-schema-to-ts#readme
- json-schema-traverse 1.0.0 — https://github.com/epoberezkin/json-schema-traverse#readme
- jsonwebtoken 9.0.3
- jwa 2.0.2
- jws 4.0.1
- kysely 0.29.9 — https://kysely.dev
- langchain 1.6.11 — https://github.com/langchain-ai/langchainjs/tree/main/libs/langchain/
- langsmith 0.14.6
- lazystream 1.0.1 — https://github.com/jpommerening/node-lazystream
- lodash 4.18.1 — https://lodash.com/
- lodash.camelcase 4.3.0 — https://lodash.com/
- lodash.includes 4.3.0 — https://lodash.com/
- lodash.isboolean 3.0.3 — https://lodash.com/
- lodash.isinteger 4.0.4 — https://lodash.com/
- lodash.isnumber 3.0.3 — https://lodash.com/
- lodash.isplainobject 4.0.6 — https://lodash.com/
- lodash.isstring 4.0.1 — https://lodash.com/
- lodash.once 4.1.1 — https://lodash.com/
- lru.min 1.1.5
- luxon 3.7.2
- magic-string 1.4.5
- magicast 0.5.5
- marked 14.0.0 — https://marked.js.org
- memory-pager 1.5.0 — https://github.com/mafintosh/memory-pager
- mkdirp 3.0.1
- mkdirp-classic 0.5.3 — https://github.com/mafintosh/mkdirp-classic
- monaco-editor 0.57.0 — https://github.com/microsoft/monaco-editor
- motion 14.13.0
- motion-dom 14.13.0
- motion-utils 14.7.0
- mri 1.2.0
- ms 2.1.3
- msgpackr 2.1.4
- msgpackr-extract 3.0.7
- mustache 4.2.0 — https://github.com/janl/mustache.js
- mysql2 3.27.0 — https://sidorares.github.io/node-mysql2/docs
- nan 2.30.0
- nanoid 3.3.20
- nanostores 1.5.5
- native-duplexpair 1.0.0 — https://github.com/tediousjs/native-duplexpair#readme
- node-abort-controller 3.1.1 — https://github.com/southpolesteve/node-abort-controller#readme
- node-addon-api 7.1.1 — https://github.com/nodejs/node-addon-api
- node-gyp-build-optional-packages 5.2.2 — https://github.com/prebuild/node-gyp-build
- normalize-path 3.0.0 — https://github.com/jonschlinkert/normalize-path
- obug 3.0.0 — https://github.com/sxzz/obug#readme
- on-exit-leak-free 2.1.2 — https://github.com/mcollina/on-exit-or-gc#readme
- open 11.0.4
- p-finally 1.0.0
- p-queue 6.6.2
- p-queue 9.3.5
- p-retry 7.1.1
- p-timeout 3.2.0
- p-timeout 7.0.2
- path-key 3.1.1
- pg 8.23.1 — https://github.com/brianc/node-postgres
- pg-cloudflare 1.4.1
- pg-connection-string 2.14.1 — https://github.com/brianc/node-postgres/tree/master/packages/pg-connection-string
- pg-pool 3.14.0 — https://github.com/brianc/node-postgres/tree/master/packages/pg-pool#readme
- pg-protocol 1.16.1
- pg-types 2.2.0 — https://github.com/brianc/node-pg-types
- pgpass 1.0.5
- picomatch 4.0.7 — https://github.com/micromatch/picomatch
- pino 10.4.0 — https://getpino.io
- pino-abstract-transport 3.0.0 — https://github.com/pinojs/pino-abstract-transport#readme
- pino-std-serializers 7.1.0 — https://github.com/pinojs/pino-std-serializers#readme
- postcss 8.5.32 — https://postcss.org/
- postgres-array 2.0.0
- postgres-bytea 1.0.1
- postgres-date 1.0.7
- postgres-interval 1.2.0
- powershell-utils 0.2.1
- process 0.11.10
- process-nextick-args 2.0.1 — https://github.com/calvinmetcalf/process-nextick-args
- process-warning 5.1.1 — https://github.com/fastify/fastify-warning#readme
- proper-lockfile 4.1.2 — https://github.com/moxystudio/node-proper-lockfile
- properties-reader 3.0.1
- pump 3.0.4
- punycode 2.3.1 — https://mths.be/punycode
- quick-format-unescaped 4.0.4 — https://github.com/davidmarkclements/quick-format#readme
- quickjs-emscripten-core 0.32.0
- react 19.3.1 — https://react.dev/
- react-dom 19.3.1 — https://react.dev/
- react-remove-scroll 2.7.2
- react-remove-scroll-bar 2.3.8
- react-style-singleton 2.2.3 — https://github.com/theKashey/react-style-singleton#readme
- readable-stream 2.3.8
- readable-stream 3.6.2
- readable-stream 4.8.0 — https://github.com/nodejs/readable-stream
- real-require 1.0.0 — https://github.com/pinojs/real-require
- redis-errors 1.2.0 — https://github.com/NodeRedis/redis-errors#readme
- require-directory 2.1.1 — https://github.com/troygoode/node-require-directory/
- require-from-string 2.0.2
- ret 0.5.1
- retry 0.12.0 — https://github.com/tim-kos/node-retry
- reusify 1.1.0 — https://github.com/mcollina/reusify#readme
- rfdc 1.4.1 — https://github.com/davidmarkclements/rfdc#readme
- rolldown 1.2.19 — https://rolldown.rs/
- rou3 0.9.2
- run-applescript 7.1.0
- safe-buffer 5.1.2 — https://github.com/feross/safe-buffer
- safe-buffer 5.2.1 — https://github.com/feross/safe-buffer
- safe-regex2 5.1.2 — https://github.com/fastify/safe-regex2
- safe-stable-stringify 2.5.0 — https://github.com/BridgeAR/safe-stable-stringify#readme
- safer-buffer 2.1.2
- scheduler 0.28.0 — https://react.dev/
- seroval 1.8.1 — https://seroval.vercel.app
- seroval-plugins 1.8.0 — https://seroval.vercel.app/docs/using-plugins
- set-cookie-parser 3.2.2 — https://github.com/nfriedly/set-cookie-parser
- shebang-command 2.0.0
- shebang-regex 3.0.0
- sonic-boom 4.2.1 — https://github.com/pinojs/sonic-boom#readme
- sparse-bitfield 3.0.3 — https://github.com/mafintosh/sparse-bitfield
- sql-escaper 1.10.6
- ssh-remote-port-forward 1.0.4 — https://github.com/cristianrgreco/ssh-remote-port-forward#readme
- ssh2 1.17.0
- standard-as-callback 2.1.0 — https://github.com/luin/asCallback#readme
- standardwebhooks 1.3.0 — https://github.com/standard-webhooks/standard-webhooks/tree/main/libraries/javascript
- std-env 4.3.0
- streamx 2.28.1 — https://github.com/mafintosh/streamx
- string_decoder 1.1.1 — https://github.com/nodejs/string_decoder
- string_decoder 1.3.0 — https://github.com/nodejs/string_decoder
- string-width 4.2.3
- string-width 5.1.2
- strip-ansi 6.0.1
- strip-ansi 7.2.0
- tailwindcss 4.3.5 — https://tailwindcss.com
- tapable 2.3.3 — https://github.com/webpack/tapable
- tar-fs 2.1.5 — https://github.com/mafintosh/tar-fs
- tar-fs 3.1.3 — https://github.com/mafintosh/tar-fs
- tar-stream 2.2.0 — https://github.com/mafintosh/tar-stream
- tar-stream 3.2.2 — https://github.com/mafintosh/tar-stream
- tedious 20.0.0 — https://github.com/tediousjs/tedious
- teex 1.0.1 — https://github.com/mafintosh/teex
- testcontainers 12.2.1 — https://github.com/testcontainers/testcontainers-node#readme
- thread-stream 4.2.1 — https://github.com/mcollina/thread-stream#readme
- tinybench 6.2.3 — https://github.com/tinylibs/tinybench#readme
- tinyexec 1.3.1 — https://github.com/tinylibs/tinyexec#readme
- tinyglobby 0.2.17 — https://superchupu.dev/tinyglobby
- tinyrainbow 3.2.0 — https://github.com/tinylibs/tinyrainbow#readme
- tmp 0.2.7 — http://github.com/raszi/node-tmp
- toad-cache 3.7.4 — https://github.com/kibertoad/toad-cache
- tr46 6.0.0
- ts-algebra 2.0.0 — https://github.com/ThomasAribart/ts-algebra#readme
- tsx 4.23.15 — https://tsx.hirok.io
- turbo 2.11.11 — https://turborepo.dev
- turndown 7.2.4
- turndown-plugin-gfm 1.0.2
- undici 8.12.4 — https://undici.nodejs.org
- undici-types 5.26.5 — https://undici.nodejs.org
- undici-types 6.21.0 — https://undici.nodejs.org
- uqr 0.1.3 — https://github.com/unjs/uqr#readme
- use-callback-ref 1.3.3
- use-sidecar 1.1.3 — https://github.com/theKashey/use-sidecar
- use-sync-external-store 1.7.0
- util-deprecate 1.0.2 — https://github.com/TooTallNate/util-deprecate
- vite 8.3.8 — https://vite.dev
- vitest 5.1.0 — https://vitest.dev
- whatwg-url 15.1.0
- why-is-node-running 3.2.1 — https://github.com/mafintosh/why-is-node-running
- wrap-ansi 7.0.0
- wrap-ansi 8.1.0
- wsl-utils 1.0.1
- xtend 4.0.2 — https://github.com/Raynos/xtend
- yargs 17.7.3 — https://yargs.js.org/
- zip-stream 6.0.1 — https://github.com/archiverjs/node-zip-stream
- zod 4.6.7 — https://zod.dev
- zustand 4.5.7 — https://github.com/pmndrs/zustand
- zustand 5.0.16 — https://github.com/pmndrs/zustand

### Apache-2.0 (71)

- @ai-sdk/anthropic 4.0.105 — https://ai-sdk.dev/docs
- @ai-sdk/gateway 4.0.146 — https://ai-sdk.dev/docs
- @ai-sdk/google 4.0.121 — https://ai-sdk.dev/docs
- @ai-sdk/openai 4.0.118 — https://ai-sdk.dev/docs
- @ai-sdk/openai-compatible 3.0.92 — https://ai-sdk.dev/docs
- @ai-sdk/provider 4.0.38 — https://ai-sdk.dev/docs
- @ai-sdk/provider-utils 5.0.81 — https://ai-sdk.dev/docs
- @anthropic-ai/sdk 1.19.0
- @aws-sdk/checksums 3.1002.5 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/checksums
- @aws-sdk/client-s3 3.1169.0 — https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-s3
- @aws-sdk/core 3.981.0 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/core
- @aws-sdk/credential-provider-env 3.972.84 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-env
- @aws-sdk/credential-provider-http 3.972.86 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-http
- @aws-sdk/credential-provider-ini 3.973.30 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-ini
- @aws-sdk/credential-provider-login 3.972.92 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-login
- @aws-sdk/credential-provider-node 3.972.97 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-node
- @aws-sdk/credential-provider-process 3.972.84 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-process
- @aws-sdk/credential-provider-sso 3.973.28 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-sso
- @aws-sdk/credential-provider-web-identity 3.972.90 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-web-identity
- @aws-sdk/middleware-sdk-s3 3.972.89 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/middleware-sdk-s3
- @aws-sdk/nested-clients 3.998.3 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages/nested-clients
- @aws-sdk/s3-request-presigner 3.1169.0 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages/s3-request-presigner
- @aws-sdk/signature-v4-multi-region 3.996.52 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages/signature-v4-multi-region
- @aws-sdk/token-providers 3.1166.0 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages/token-providers
- @aws-sdk/types 3.975.1 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/types
- @aws-sdk/xml-builder 3.972.43 — https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/xml-builder
- @aws/lambda-invoke-store 0.3.0 — https://github.com/awslabs/aws-lambda-invoke-store
- @balena/dockerignore 1.0.2
- @google/generative-ai 0.24.1 — https://github.com/google/generative-ai-js#readme
- @grpc/grpc-js 1.14.7 — https://grpc.io/
- @grpc/proto-loader 0.7.15 — https://grpc.io/
- @grpc/proto-loader 0.8.1 — https://grpc.io/
- @mozilla/readability 0.6.0 — https://github.com/mozilla/readability
- @opentelemetry/api 1.10.0 — https://github.com/open-telemetry/opentelemetry-js/tree/main/api
- @playwright/test 1.65.0 — https://playwright.dev
- @smithy/core 3.40.0 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/core
- @smithy/credential-provider-imds 4.5.2 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/credential-provider-imds
- @smithy/fetch-http-handler 5.8.1 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/fetch-http-handler
- @smithy/node-http-handler 4.14.2 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/node-http-handler
- @smithy/signature-v4 5.7.5 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/signature-v4
- @smithy/types 4.20.0 — https://github.com/smithy-lang/smithy-typescript/tree/main/packages/types
- @vercel/oidc 3.2.0 — https://vercel.com
- @workflow/serde 4.1.0
- ai 7.0.173 — https://ai-sdk.dev/docs
- b4a 1.9.0 — https://github.com/holepunchto/b4a#readme
- bare-buffer 3.7.2 — https://github.com/holepunchto/bare-buffer#readme
- bare-events 2.9.2 — https://github.com/holepunchto/bare-events#readme
- bare-fs 4.8.4 — https://github.com/holepunchto/bare-fs#readme
- bare-path 3.1.3 — https://github.com/holepunchto/bare-path#readme
- bare-stream 2.13.4 — https://github.com/holepunchto/bare-stream#readme
- bare-url 2.5.7 — https://github.com/holepunchto/bare-url
- bson 7.4.0
- cluster-key-slot 1.1.1 — https://github.com/Salakar/cluster-key-slot#readme
- crc-32 1.2.2 — https://sheetjs.com/
- denque 2.1.0 — https://docs.page/invertase/denque
- detect-libc 2.1.2
- docker-modem 5.0.7
- dockerode 5.0.1
- drizzle-orm 0.45.4 — https://orm.drizzle.team
- ecdsa-sig-formatter 1.0.11 — https://github.com/Brightspace/node-ecdsa-sig-formatter#readme
- events-universal 1.0.1 — https://github.com/holepunchto/events-universal#readme
- expect-type 1.4.0 — https://github.com/mmkal/expect-type#readme
- long 5.3.2
- mongodb 7.10.1 — https://github.com/mongodb/node-mongodb-native
- mongodb-connection-string-url 7.0.3 — https://github.com/mongodb-js/mongodb-connection-string-url
- openai 7.72.0
- playwright 1.65.0 — https://playwright.dev
- playwright-core 1.65.0 — https://playwright.dev
- readdir-glob 1.1.3 — https://github.com/Yqnn/node-readdir-glob
- text-decoder 1.2.7 — https://github.com/holepunchto/text-decoder#readme
- typescript 5.9.3 — https://www.typescriptlang.org/

### ISC (37)

- @isaacs/cliui 8.0.2
- boolbase 2.0.0 — https://github.com/fb55/boolbase
- chownr 1.1.4
- cliui 8.0.1
- d3-color 3.1.1 — https://d3js.org/d3-color/
- d3-dispatch 3.0.2 — https://d3js.org/d3-dispatch/
- d3-drag 3.0.1 — https://d3js.org/d3-drag/
- d3-interpolate 3.0.2 — https://d3js.org/d3-interpolate/
- d3-selection 3.0.1 — https://d3js.org/d3-selection/
- d3-timer 3.0.2 — https://d3js.org/d3-timer/
- d3-transition 3.0.2 — https://d3js.org/d3-transition/
- d3-zoom 3.0.1 — https://d3js.org/d3-zoom/
- fastq 1.20.3 — https://github.com/mcollina/fastq#readme
- foreground-child 3.3.1
- get-caller-file 2.0.5 — https://github.com/stefanpenner/get-caller-file#readme
- glob 10.5.0
- inherits 2.0.4
- isexe 2.0.0 — https://github.com/isaacs/isexe#readme
- linkedom 0.18.14 — https://github.com/WebReflection/linkedom#readme
- lru-cache 10.4.3
- lucide-react 1.72.0 — https://lucide.dev
- minimatch 5.1.9
- minimatch 9.0.9
- once 1.4.0
- pg-int8 1.0.1
- picocolors 1.1.1
- semver 7.8.6
- signal-exit 3.0.7 — https://github.com/tapjs/signal-exit
- signal-exit 4.1.0
- split-ca 1.0.1 — https://github.com/bushong1/split-ca
- split2 4.2.0
- uhyphen 0.2.0 — https://github.com/WebReflection/uhyphen#readme
- which 2.0.2
- wrappy 1.0.2 — https://github.com/npm/wrappy
- y18n 5.0.8 — https://github.com/yargs/y18n
- yaml 2.9.1 — https://eemeli.org/yaml/
- yargs-parser 21.1.1

### BSD-3-Clause (21)

- @js-joda/core 6.3.2 — https://js-joda.github.io/js-joda
- @protobufjs/aspromise 1.1.2
- @protobufjs/base64 1.1.2
- @protobufjs/codegen 2.0.5
- @protobufjs/eventemitter 1.1.1
- @protobufjs/fetch 1.1.1
- @protobufjs/float 1.0.2
- @protobufjs/path 1.1.2
- @protobufjs/pool 1.1.0
- @protobufjs/utf8 1.1.2
- bcrypt-pbkdf 1.0.2
- buffer-equal-constant-time 1.0.1
- d3-ease 3.0.2 — https://d3js.org/d3-ease/
- fast-uri 3.1.9 — https://github.com/fastify/fast-uri
- fast-uri 4.2.3 — https://github.com/fastify/fast-uri
- ieee754 1.2.1
- light-my-request 6.8.0 — https://github.com/fastify/light-my-request#readme
- protobufjs 7.6.6 — https://protobufjs.github.io/protobuf.js/
- secure-json-parse 4.1.1 — https://github.com/fastify/secure-json-parse#readme
- source-map-js 1.2.2 — https://github.com/7rulnik/source-map-js
- sprintf-js 1.1.3

### BSD-2-Clause (14)

- @mixmark-io/domino 2.2.0
- css-select 7.0.0
- css-what 8.1.0
- domelementtype 2.3.0
- domelementtype 3.0.0
- domhandler 5.0.3
- domhandler 6.0.1
- domutils 3.2.2
- domutils 4.0.2
- entities 4.5.0
- entities 7.0.1
- entities 8.1.0
- nth-check 3.0.1 — https://github.com/fb55/nth-check
- webidl-conversions 8.0.1

### BlueOak-1.0.0 (5)

- graceful-fs 4.2.12
- jackspeak 3.4.3
- minipass 7.1.3
- package-json-from-dist 1.0.1
- path-scurry 1.11.1

### OFL-1.1 (5)

- @fontsource/almarai 5.3.0 — https://fontsource.org/fonts/almarai
- @fontsource/ibm-plex-mono 5.3.0 — https://fontsource.org/fonts/ibm-plex-mono
- @fontsource/ibm-plex-sans 5.3.0 — https://fontsource.org/fonts/ibm-plex-sans
- @fontsource/ibm-plex-sans-arabic 5.3.0 — https://fontsource.org/fonts/ibm-plex-sans-arabic
- @fontsource/plus-jakarta-sans 5.3.0 — https://fontsource.org/fonts/plus-jakarta-sans

### Unlicense (3)

- fast-sha256 1.3.0
- isbot 5.2.3 — https://isbot.js.org
- tweetnacl 0.14.5 — https://tweetnacl.js.org

### MPL-2.0 (2)

- axe-core 4.11.1 — https://www.deque.com/axe/
- lightningcss 1.33.0

### (AFL-2.1 OR BSD-3-Clause) (1)

- json-schema 0.4.0

### (MPL-2.0 OR Apache-2.0) (1)

- dompurify 3.5.0 — https://github.com/cure53/DOMPurify

### 0BSD (1)

- tslib 2.9.1 — https://www.typescriptlang.org/

### MIT OR Apache-2.0 (1)

- @biomejs/biome 2.6.7 — https://biomejs.dev

### MIT-0 (1)

- nodemailer 10.6.7 — https://nodemailer.com/

<!-- END GENERATED -->


## Text Embeddings Inference (retrieval eval and reranker deployment)

- Source: https://github.com/huggingface/text-embeddings-inference
- Commit: `e80ef225ed0e6cb1717ce632a6a84b6cf211bb67` (CPU image 1.9.4)
- Image: `ghcr.io/huggingface/text-embeddings-inference@sha256:8419f533857b503ebf6ec292a95d4f1cf9c0464ac8b8abeef39518cf110e5726`
- Licence: Apache-2.0, https://github.com/huggingface/text-embeddings-inference/blob/e80ef225ed0e6cb1717ce632a6a84b6cf211bb67/LICENSE
- Use: unmodified inference image, configured for authenticated reranking. Info/debug logging is disabled because upstream's startup Args debug output includes its API key.

## BGE reranker weights

- Source: https://huggingface.co/BAAI/bge-reranker-v2-m3
- Commit: `953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e`
- Licence: Apache-2.0, recorded in the model card at that revision.
- Use: multilingual cross-encoder serving through TEI. No model source was copied into the application.

## BGE reranker CPU export

- Source: https://huggingface.co/newtechstudio/bge-reranker-v2-m3-onnx
- Commit: `5ae1fc0cfa7c2097ba2303c8a0db443d0597b3a7`
- Licence: Apache-2.0, recorded in the pinned model card.
- Use: CPU-compatible ONNX export of the BAAI cross-encoder, loaded by the pinned TEI service.

## Provider marks

The Google G is shipped as Google's own file and is never redrawn or approximated. It is
multicolour and is displayed exactly as supplied, and it is used only to link to Google's own
sign-in, which Google's brand guidance lists as a permitted use. Nothing here is a grant of
trademark rights.

The GitHub Mark was removed on 2026-12-11 together with GitHub sign-in (ADR-078 §9). The file is
no longer in the repository and is no longer distributed.

The channel marks on the sign-in brand panel (ADR-100) are simple-icons' paths, unchanged, drawn
in one colour (the panel ink) at a small size beside each brand's own name. They show where a
Wakeelk agent can answer, through an inbox or provider, and imply no partnership or endorsement.
Nothing here is a grant of trademark rights.
