# NEXBEAM

NEXBEAM is a high-performance, private, and secure peer-to-peer (P2P) file transfer application built with React, TypeScript, and Vite. Utilizing direct browser-to-browser WebRTC connections, NEXBEAM allows users to transfer files of any size with zero cloud storage intermediates, protected by a cutting-edge hybrid Post-Quantum Cryptographic handshake.

---

## 🚀 Key Features

*   **Serverless Direct P2P**: Direct browser-to-browser transfers via WebRTC `RTCDataChannel`.
*   **Hybrid Post-Quantum Cryptography (PQC)**: Session key exchange secured by hybrid ML-KEM-768 + X25519, signed with ML-DSA-65 to ensure resilience against future quantum computing attacks.
*   **Selective Repeat ARQ (SACK)**: High-performance, custom sliding-window transport protocol with incremental bitmap indexing for low-overhead out-of-order packet retransmission.
*   **AIMD Congestion Control**: Additive Increase/Multiplicative Decrease sliding-window size adjustments based on smoothed RTT metrics.
*   **Session Auto-Resumption**: Interrupted transfers automatically resume where they left off, queried instantly from an IndexedDB compound index `(fileName, fileSize, fileHash)`.
*   **Zero File Size Limits**: Large files are sliced, encrypted, and streamed on-the-fly without overloading the browser's memory.
*   **Private & Secure**: Zero third-party tracking scripts. Integrates a lightweight telemetry module that fully redacts PII before sending logs to a config-based POST endpoint.
*   **PWA Ready & Installable**: Fully responsive design conforming to premium UI aesthetics with clean install options.

---

## 🛠️ Technical Architecture

```mermaid
flowchart TD
    subgraph Handshake [1. Authenticated Hybrid Handshake]
        A[Sender] -- "ECDH (X25519) + ML-KEM + ML-DSA" --> B[Receiver]
        B -- "6-Digit SAS Code Verified" --> A
    end
    subgraph Transport [2. Sliding Window & Congestion Control]
        A -- "AES-GCM Encrypted Chunks" --> B
        B -- "Incremental SACK Acknowledgement" --> A
        A -- "AIMD Congestion Control (RTT)" --> A
    end
    subgraph Storage [3. Reassembly & Finalization]
        B -- "Write Chunks" --> C[(IndexedDB ChunkStore)]
        C -- "Finalize File Reassembly" --> D[Verify SHA3-256 Hash]
        D -- "Success" --> E[Save File to Disk]
    end
```

### 1. Hybrid Handshake & Security
*   **Key Agreement**: Combines classical Diffie-Hellman (`X25519`) with post-quantum Key Encapsulation Mechanism (`ML-KEM-768`) to guarantee forward secrecy.
*   **Authentication**: Handshake transcripts are verified using digital signatures (`ML-DSA-65`).
*   **Short Authentication String (SAS)**: Displays a matching 6-digit confirmation code on both sender and receiver screens (derived from HKDF on combined secrets + transcript hash) to guard against machine-in-the-middle (MitM) attacks.
*   **Data Encryption**: Chunks are encrypted on-the-fly using authenticated `AES-256-GCM` (AEAD).

### 2. Transport Protocol (SACK)
To bypass WebRTC channel congestion, the application implements a custom transport protocol:
*   **Sliding Window**: Sender streams multiple chunks continuously without waiting for individual ACKs, keeping the channel full.
*   **Incremental Bitset**: The receiver maintains a SACK bitmap incrementally in memory. As blocks write to IndexedDB, it updates `cumulativeAck` and the hex-encoded bitset in $O(1)$ time, eliminating main-thread blocking scans.
*   **RTT & Loss Detection**: Retransmissions are triggered by timeout packet detection (RTT $\times 3$). When packet loss is detected, window size and chunk targets shrink aggressively to preserve channel stability.

---

## 📂 Project Structure

```
├── api/                  # Vercel serverless functions (TURN credential broker)
├── public/               # Static assets, Web manifest, robots.txt, sitemap
├── src/
│   ├── components/       # UI Components (Connection status, Error Boundary, QR Scanner)
│   ├── crypto/           # Crypto implementation (AEAD, KeyManager, PQHandshake)
│   ├── engine/           # File transfer logic (TransferEngine, ChunkScheduler, ChunkStore)
│   ├── hooks/            # Custom React hooks (usePeer, useTransferEngine)
│   ├── protocol/         # Message definitions and protocol framing
│   ├── screens/          # Main application screens (Send, Receive)
│   ├── storage/          # SessionStore and IndexedDB configurations
│   ├── utils/            # Helper utilities and telemetry
│   ├── App.tsx           # Application routing and view coordinator
│   └── main.tsx          # React entry point wrapped with Error Boundary
├── vercel.json           # Vercel deployment, SPA routing rewrites, and security CSP headers
└── tailwind.config.js    # Design system configuration (Outfit & Plus Jakarta Sans fonts)
```

---

## 💻 Local Development

### Prerequisites
*   [Node.js](https://nodejs.org/) (v18 or higher)
*   [npm](https://www.npmjs.com/)

### Installation
1.  Clone the repository:
    ```bash
    git clone https://github.com/kaunshivansh/NEXBEAM.git
    cd NEXBEAM
    ```
2.  Install dependencies:
    ```bash
    npm install
    ```

### Running Locally
Run the local Vite development server:
```bash
npm run dev
```

### Building for Production
Compile code and build optimized static assets:
```bash
npm run build
```
The compiled output will be generated in the `dist` directory.

### Testing & Linting
Run the unit test suite (Vitest):
```bash
npm run test
```
Run the code quality checks (ESLint):
```bash
npm run lint
```

---

## 🌐 Production Deployment (Vercel)

NEXBEAM is configured to deploy directly to Vercel as a static Single Page Application with serverless API helper functions.

### 1. Configure metered.ca TURN Server API
To enable NAT-traversal across restricted firewall networks:
1.  Sign up for a free/paid account on [metered.ca](https://www.metered.ca/).
2.  Configure your environment variables in the Vercel project dashboard:
    *   `METERED_API_KEY`: Your metered.ca API Key.
    *   `METERED_APP_NAME`: Your metered.ca Application name (defaults to `nexbeam`).
3.  The serverless function at `/api/turn` will dynamically fetch temporary credentials to avoid exposure of static credentials. If metered.ca keys are absent, it falls back to public STUN servers.

### 2. Configure Telemetry (Optional)
If you wish to collect anonymous, redacted error telemetry logs:
*   Define the environment variable `VITE_TELEMETRY_ENDPOINT` pointing to your HTTP logging endpoint.

---

## 🔒 Security & Privacy Practices

*   **No File Metadata Exposure**: Filenames are verified to prevent path traversal (`..` or `/`) and limit size ranges, but are never sent over telemetry.
*   **Strict Security Headers**: Standard HTTP headers in `vercel.json` enforce:
    *   `Content-Security-Policy (CSP)`: Disallows unsafe injections, restricts connection routes, and blocks framing.
    *   `Strict-Transport-Security (HSTS)`: Restricts connection to HTTPS.
    *   `X-Frame-Options: DENY`: Prevents clickjacking.
    *   `X-Content-Type-Options: nosniff`: Prevents MIME-sniffing.
