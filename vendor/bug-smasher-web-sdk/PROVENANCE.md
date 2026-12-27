# Vendored `@bug-smasher/web-sdk` Provenance

## Artifact Summary

| Field           | Value                                                              |
| :-------------- | :----------------------------------------------------------------- |
| Package         | `@bug-smasher/web-sdk`                                             |
| Version         | `0.1.0` (`WIDGET_SDK_VERSION`)                                     |
| Build SHA       | `2792fdfd01a6` (`BUILD_SHA`)                                       |
| Source Artifact | `packages/web-sdk/dist/bundle/bug-smasher-web-sdk.mjs` (Zod-free)  |
| Vendored Path   | `vendor/bug-smasher-web-sdk/bug-smasher-web-sdk.mjs`               |
| File Size       | `153780` bytes (~151 KB raw)                                       |
| SHA-256         | `1e6e5be26c884163b884ca96ada8bf3c4b2d4f163c0cb3338b326bd0fcbab431` |

## Integrity Verification

Verify the vendored bundle checksum from the repository root:

```bash
echo "1e6e5be26c884163b884ca96ada8bf3c4b2d4f163c0cb3338b326bd0fcbab431  vendor/bug-smasher-web-sdk/bug-smasher-web-sdk.mjs" | sha256sum -c -
```

## CSP & `adoptedStyleSheets` Note

Production and preview builds enforce `style-src 'self'` (without `'unsafe-inline'`). The vendored `@bug-smasher/web-sdk` bundle styles its Shadow DOM widget using `CSSStyleSheet` and `shadowRoot.adoptedStyleSheets`, which complies with `style-src 'self'` in modern browsers (Chromium, Firefox, Safari).

The bundle retains a fallback `document.createElement('style')` injection path solely for legacy browser engines that lack `adoptedStyleSheets`; on such legacy browsers, `style-src 'self'` blocks inline `<style>` injection, leaving the widget unstyled unless `adoptedStyleSheets` is supported.
