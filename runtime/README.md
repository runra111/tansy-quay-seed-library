# Browser runtime

A copy of the reference browser runtime from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web),
folder `skills/agentify-website/runtime/`, at commit
`1dea725bfd77e2a6cdeca13eea3547ad7672fabe` (22 December 2026). That copy is itself based on
nsdeploy. Licence: Apache 2.0, see `LICENSE.txt`. Each file changed here says so near its top.

Left out, because this site has its own chat panel and keeps keys in memory only: `ui.js`,
`index.js`, `byok.js`, the two provider sign-in files, `in-use-line.js`, `turn-status.js`,
`enter-key.js`, `cruse-render.js` and the LangChain bundle.

Changes made for this project:

| File | Change | Why |
| --- | --- | --- |
| `runner.js` | A partner network in any other folder needs the visitor's approval, even on the same origin, and the approval is remembered for that folder only (`isOtherSite`). | The spec lets a site be an origin or a subpath. Two libraries on one host are still two parties. |
| `remote.js`, `engine.js` | Public files are given 8 seconds (`PUBLIC_FILE_TIMEOUT_MS`). A manifest with no networks is refused with a clear message. | A partner that never answers must not hold the page. |
| `remote.js` | A redirect while reading a public file is an error. | The visitor approved one address. The spec treats a redirect to another origin as a new destination. |
| `llm.js` | The address `browser://rules` runs a script the page provides (`setLocalScript`) in place of a model. | The site answers a visitor who has no key, and says that a fixed script is answering. |
| `engine.js` | `enableLangChain` removed. | Its bundle is not shipped. |
| `engine.js` | `loadTop` no longer fetches a manifest from the visitor's model service to see whether it is another site's mock. | Settings are never saved here, so the case cannot occur, and the extra request is avoided. |
