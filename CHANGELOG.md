# Changelog

## [Phase 1] - Critical Security & Data-Integrity Fixes

Implemented authenticated handshakes by deriving a 6-digit Short Authentication String (SAS) using HKDF on combined session secrets and transcript hashes, which is rendered in the UI to prevent machine-in-the-middle attacks. Added automated testing for the PQHandshake. Implemented session state deletion and chunk storage cleanup upon successful transfer completion, failed transfers, or session cancellation to prevent data leaks. Added strict incoming metadata limits and validation on file names (rejecting path traversal characters and excessive lengths) to mitigate directory traversal and memory exhaustion vectors. Replaced insecure random number generation with a cryptographically secure random value source to eliminate pairing code predictability and modulo bias, and corrected the pairing-code input validation routing workflow. Added `/api/turn` serverless API route to fetch dynamic TURN credentials from metered.ca.

## [Phase 2] - Performance & Indexing

Optimized SACK (Selective ACK) generation by maintaining the cumulativeAck and SACK bitset bytes incrementally in memory as blocks are written, and using a sackDirty flag to check for updates. This avoids highly expensive O(N) scans over the completed boolean array when sending acknowledgments. Reconnected the ChunkScheduler to log target size updates and update congestion control/loss parameters whenever timeout packets or RTT samples are received. Upgraded the IndexedDB database to version 2, created a compound index on (fileName, fileSize, merkleRoot) during database upgrades, and updated session matching queries to retrieve records directly from the index using IDBKeyRange.only, eliminating cursor scanning over all entries.

## [Phase 3] - Dead Code & Wiring Cleanup

Removed duplicate chunk-completion marking and debounced persistence caching in `SessionManager` (shifting state management fully to `TransferEngine`'s unified throttled save mechanism). Updated `Resumption.test` to save session states directly in local storage. Cleaned up unused network payloads `AckPayload` and `ErrorPayload` from `MessageTypes`. Renamed all remaining instances of `merkleRoot` to `fileHash` across the codebase (including types, tests, and IndexedDB compound indexes, upgrading IndexedDB schema to version 3). Removed the obsolete `buildMerkleRoot` function from `Integrity` as single-pass SHA3-256 is used instead. Added final SHA3-256 hash integrity validation on the receiver's finalized file to ensure bit-perfect transfers before triggering success callbacks, guarded behind Capacitor native checks. Throttled Android foreground service notification updates to at most once per second to optimize main thread responsiveness.

## [Phase 4] - Production Hardening & Observability

Created a React `ErrorBoundary` component to catch uncaught application errors, rendering a modern glassmorphic recovery screen with an easy reload trigger and collapsible technical error logs. Integrated a lightweight, privacy-respecting telemetry wrapper in `src/utils/telemetry.ts` that strips personal information (such as file names, hashes, user codes, and peer IDs) and sends redacted errors and events to a config-based POST endpoint. Wired this telemetry to report uncaught UI crashes and file transfer errors or updates. Optimized the load performance of the application by dynamically importing the `html5-qrcode` library inside `QRScanner` only when the camera interface is activated, shrinking the main JavaScript bundle size from ~838KB to ~472KB. Added a `vercel.json` configuration file to define SPA path rewrites and enforce strict security headers, including Content Security Policy (CSP), Strict-Transport-Security (HSTS), X-Frame-Options, X-Content-Type-Options, and Referrer-Policy.

## [Phase 5] - SEO & Discoverability

Configured comprehensive SEO tags (Open Graph and Twitter Card tags) in `index.html` to enhance previews on social sharing platforms and search engines. Added structured JSON-LD Schema.org metadata for a WebApplication to aid crawlability. Configured Outfit and Plus Jakarta Sans Google Fonts as the default sans-serif font family in the Tailwind config to provide a premium design theme. Created a Web App Manifest `public/manifest.webmanifest` for standalone application installability, a search engine crawling configuration `public/robots.txt`, and a single-entry indexation helper `public/sitemap.xml`. Added a full-page CSS styled `<noscript>` banner informing users of browser capability requirements.




