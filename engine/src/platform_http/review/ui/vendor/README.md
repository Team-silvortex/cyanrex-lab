# Streaming SHA-256 for file transfers

The standalone platform host embeds this module when a file-enabled conversation opens. No runtime CDN, worker or npm install is required. The library computes the whole-file digest incrementally. Web Crypto checks each 4 MiB block and the local fingerprint. The verifier on the host uses Rust sha2.

To reproduce the unchanged module on Linux x64 in an empty directory, run

```sh
npm install --ignore-scripts --save-exact @noble/hashes@2.5.1 @esbuild/linux-x64@0.25.12
printf '%s\n' 'export { sha256 } from "@noble/hashes/sha2.js";' > hash-entry.js
node_modules/@esbuild/linux-x64/bin/esbuild hash-entry.js --bundle --platform=browser --format=esm --target=es2022 --legal-comments=none --outfile=sha256.js
sha256sum sha256.js
{ printf '/*! @noble/hashes 2.5.1, bundled ESM. See vendor/README.md.\n'; cat node_modules/@noble/hashes/LICENSE; printf '\n*/\n'; cat sha256.js; } > bundled.js
```

The npm tarball integrity values recorded at build time are

- @noble/hashes `sha512-mhnBGOEFngMqupzVZ3fN0kiDrb5SMM9mXnG3FE4FlUSR+wRlaUr1P5GGvTc7aaiZfW5ZtDwPMILuy7IyNpIE4g==`
- @esbuild/linux-x64 `sha512-uqZMTLr/zR/ed4jIGnwSLkaHmPjOjJvnm6TVVitAa08SLS9Z0VM8wIRx7gWbJB5/J54YuIMInDquWyYvQLZkgw==`

Before adding the included MIT notice, SHA-256 of `sha256.js` is `ccd124e1f9b202c15779777a32aa7d105b5290a12ec783bf7706a5df3113165e`. Compare `bundled.js` byte for byte to the checked-in `sha256.js`. Only the latter is used by the platform.
