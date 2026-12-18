# Optional private modules (#651, open core)

Empty in the public repository. A build may check a private module out here (CI does: `.github/workflows/deploy.yml`),
one folder per module, each with a `module.json`. `tools/modules.js` says what a module may hold and where each part
goes; the README's "Open core" section says how it fits together. Everything here except this file is git-ignored.
