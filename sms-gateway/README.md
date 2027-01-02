# DICT Horizon Windows SMS Gateway (WireGuard + Cloud MAS)

A minimal-surface SMS authentication gateway designed to run on a separate Windows server connected to DICT Horizon via **WireGuard** (`10.66.0.1` <-> `10.66.0.2`).

## Security Properties
- **Zero Public Inbound Ports**: Connects outbound over WireGuard (`PersistentKeepalive = 25`).
- **Strict Interface Binding**: Listens only on `10.66.0.2:19820/UDP` (refuses `0.0.0.0`).
- **Non-HTTP Custom Protocol**: Single-packet `AES-256-GCM` over UDP.
- **Silent Drop**: Any packet from an unauthorized source IP, invalid AEAD tag, clock skew > 35s, or replayed `req_id` is silently dropped with 0 bytes returned.

## Quick Start on Windows
1. Ensure WireGuard tunnel (`10.66.0.2/32`) is connected to the DICT Horizon Linux server (`10.66.0.1`).
2. Copy `.env.example` to `.env` and fill in:
   - `SMS_GATEWAY_PSK` (must match `SMS_GATEWAY_PSK` in DICT Horizon `backend/.env`)
   - Cloud MAS settings (`MAS_BASE_URL`, `MAS_EC_NAME`, `MAS_AP_ID`, `MAS_SECRET_KEY`, `MAS_SIGN`, `MAS_SEND_MODE`)
3. Optionally restrict Windows Firewall (run as Administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "DICT-SMS-GW-WG" -Direction Inbound -Protocol UDP -LocalAddress 10.66.0.2 -LocalPort 19820 -RemoteAddress 10.66.0.1 -Action Allow
   ```
4. Start the gateway:
   ```powershell
   powershell -ExecutionPolicy Bypass -File start_gateway.ps1
   ```
